// oxlint-disable max-lines -- One connection's topics, values, schemas, and status are handled together
import { getEntryKind, protobufMessage } from '@doglog/dashboards/data/entry-kind';
import { ProtobufRegistry } from 'wpilib-protobuf';
import { StructRegistry } from 'wpilib-struct';
import { clearCameraStreams, updateCameraStreams } from '@/data/camera-streams';
import { clearStringChoosers, updateStringChoosers } from '@/data/string-choosers';
import type { DataSet } from '@/data/data-set';
import { type Entry, liveTime, parseMetadata } from '@/data/data-store';

import { setLiveConnection } from '@/data/live-connection';
import { prioritizeLiveTopics } from '@/data/live-priority';
import type { LiveRecording } from '@/data/recording';
import {
	isSchemaType,
	isSchemaPath,
	structNameFromSchemaPath,
	structSchemaPrefix,
	isStudioEntry,
	normalizeEntryName,
	systemcorePrefix,
	type Value,
	type StructSchema,
} from '@/data/samples';
import type { NtClient, ReadonlyNtClient, NtValue } from '@/nt/client';

/**
 * `connecting` until the first connection is made, `reconnecting` while trying again after it dropped, and `disconnected`
 * once the user disconnects. `no-robot-code` while only Systemcore's own server is connected.
 */
export type LiveStatus = 'connecting' | 'connected' | 'no-robot-code' | 'reconnecting' | 'disconnected';

function writable(nt: ReadonlyNtClient): nt is NtClient {
	return 'publish' in nt;
}
const rootSchemaPrefixes = [structSchemaPrefix, '/.schema/proto:'];
/** How long (µs) the NT4 client goes without hearing from the server before it drops the connection */
const idleTimeout = 3_000_000;
// Allow accelerated simulation, but a sample more than a day ahead is on a different clock.
const maxClockLead = 24 * 60 * 60 * 1_000_000;
const textDecoder = new TextDecoder();

/**
 * Add every topic and received value from `nt` to `data` and `recording`, noting when the connection drops.
 * Reconnects automatically and keeps adding to the same history. Returns a function that disconnects and closes `nt`.
 * Only robot code owns the writable connection and determines gaps. The local Driver Station follows an
 * established robot session, so its connection never starts the recording or changes the session's status.
 */
export function connectLive(
	nt: ReadonlyNtClient,
	data: DataSet,
	recording: Pick<LiveRecording, 'record'> | undefined,
	onStatus: ((status: 'connecting' | 'connected' | 'reconnecting') => void) | undefined,
	server?: 'systemcore' | 'ds',
): () => void {
	const robotCode = server === undefined;
	const remote = !writable(nt);
	if (robotCode) {
		setLiveConnection(remote ? undefined : nt);
	}

	const prefix = server === 'ds' ? '/DS:' : server === 'systemcore' ? systemcorePrefix : '';
	const priority = server === 'ds' ? undefined : prioritizeLiveTopics(nt, data.entries, prefix, remote);
	/** The session's name for a topic. Root schema paths aren't moved, since they're named by the type they describe. */
	const localName = (topicName: string): string => {
		const name = normalizeEntryName(topicName);
		return isSchemaPath(name) ? name : prefix + name;
	};
	// Tuning publishes only to the robot code server.
	function topicMetadata(properties: Record<string, unknown>) {
		const metadata = parseMetadata(properties);
		if (!robotCode && metadata['mutable'] === true) {
			metadata['mutable'] = false;
		}
		return metadata;
	}
	const structs = new StructRegistry();
	const definitions = new Map<string, string>();
	const layouts = new Map<string, StructSchema>();
	const protobufs = new ProtobufRegistry();
	// Struct and protobuf values that arrived before their schemas
	let pending: { entry: Entry; timestamp: number; bytes: Uint8Array }[] = [];
	let closed = false;
	let connected = false;
	let connectedAt = 0;
	let sessionLead = 0;
	const sessionTime = () => liveTime() + sessionLead;
	// Session clock minus the server clock for this connection
	let clockOffset = 0;
	// Newest sample time and how far ahead of the session clock it was on arrival
	let newestValueAt = 0;
	let newestLead = 0;

	/** Record the value and return its timestamp on the session clock. */
	const recordValue = (name: string, topicType: string, value: NtValue, serverTime: number): number => {
		// A publisher can send Unix time on a server using uptime. Use receipt time for both clocks in that case.
		const receivedAt = sessionTime();
		const time = serverTime + clockOffset > receivedAt + maxClockLead ? receivedAt - clockOffset : serverTime;
		// Values cached before this connection keep their original time in the recording.
		const timestamp = Math.max(time + clockOffset, connectedAt);
		if (!isSchemaType(topicType) && timestamp > newestValueAt) {
			newestValueAt = timestamp;
			newestLead = timestamp - receivedAt;
		}
		recording?.record({
			type: 'value',
			name,
			topicType,
			value,
			serverTime: time,
			...(!robotCode && { liveTime: timestamp }),
		});
		return timestamp;
	};

	/** Store packed structs directly. Return other decoded values or the name of a missing schema. */
	const decode = (entry: Entry, bytes: Uint8Array, timestamp: number): Value | string | undefined => {
		const message = protobufMessage(entry.type);
		if (message !== undefined) {
			return protobufs.decode(message, bytes);
		}
		const array = entry.kind === 'struct[]';
		const name = entry.type.slice('struct:'.length, array ? -2 : undefined);
		let layout = layouts.get(entry.type);
		if (!layout) {
			const stride = structs.getByteLength(name);
			if (typeof stride === 'string') {
				return stride;
			}
			if (stride === 0) {
				return array ? structs.decodeArray(name, bytes) : structs.decode(name, bytes);
			}
			// Validate the decoder before accepting samples for this schema.
			if (bytes.length >= stride) {
				structs.decode(name, bytes);
			} else if (array && bytes.length === 0) {
				structs.decodeArray(name, bytes);
			} else {
				return undefined;
			}
			const schemas: [string, string][] = [];
			for (const dependency of structs.getDependencies(name)) {
				const schema = definitions.get(dependency);
				if (schema !== undefined) {
					schemas.push([dependency, schema]);
				}
			}
			layout = { name, array, stride, schemas };
			layouts.set(entry.type, layout);
		}
		if (array ? bytes.length % layout.stride !== 0 : bytes.length < layout.stride) {
			return undefined;
		}
		if (data.addStruct(entry, timestamp, bytes, layout)) {
			return undefined;
		}
		return array ? structs.decodeArray(name, bytes) : structs.decode(name, bytes);
	};

	/** Add the pending values that can be decoded now that another schema arrived */
	const decodePending = (): void => {
		pending = pending.filter(({ entry, timestamp, bytes }) => {
			let decoded: Value | string | undefined;
			try {
				decoded = decode(entry, bytes, timestamp);
			} catch {
				// Doesn't match its schema
				return false;
			}
			if (typeof decoded === 'string') {
				return true;
			}
			if (decoded !== undefined) {
				data.addSample(entry, timestamp, decoded);
			}
			return false;
		});
	};

	const toValue = (entry: Entry, value: NtValue, timestamp: number): Value | undefined => {
		// By the type's kind, computed entries are numbers but their logged values are formulas
		switch (getEntryKind(entry.type)) {
			case 'unsupported':
				return undefined;
			case 'string':
				return value instanceof Uint8Array ? textDecoder.decode(value) : String(value);
			case 'struct':
			case 'struct[]': {
				if (!(value instanceof Uint8Array)) {
					return undefined;
				}
				let decoded: Value | string | undefined;
				try {
					decoded = decode(entry, value, timestamp);
				} catch {
					// Doesn't match its schema
					return undefined;
				}
				if (typeof decoded === 'string') {
					// Missing schema, decode it once the schema arrives
					pending.push({ entry, timestamp, bytes: value });
					return undefined;
				}
				return decoded;
			}
			default:
				return value instanceof Uint8Array ? undefined : value;
		}
	};

	const registerStructSchema = (name: string, schema: string): void => {
		const structName = structNameFromSchemaPath(name);
		if (structName === undefined) {
			return;
		}
		try {
			structs.register(structName, schema);
		} catch {
			// Invalid schema, values using it stay pending
			return;
		}
		definitions.set(structName, schema);
		layouts.clear();
		data.addStructSchema(structName, structs.getDefinition(structName));
		decodePending();
	};

	function receiveSchema(name: string, type: string, value: NtValue, serverTime: number): void {
		if (closed || !isSchemaType(type) || isStudioEntry(name)) {
			return;
		}
		recordValue(name, type, value, serverTime);
		if (type === 'structschema') {
			registerStructSchema(name, value instanceof Uint8Array ? textDecoder.decode(value) : String(value));
		} else if (value instanceof Uint8Array) {
			try {
				protobufs.register(value);
			} catch {
				// Invalid schema, values using it stay pending
				return;
			}
			decodePending();
		}
	}

	// Notified right away, since other windows or shared dashboards might have connected to the same server already
	nt.onConnectedChange((isConnected) => {
		if (closed) {
			return;
		}

		const wasConnected = connected;
		connected = isConnected;
		if (connected) {
			// Accelerated simulation can leave history ahead of wall time. Starting behind it would
			// freeze the live cursor and keep widgets showing the previous connection's values.
			if (robotCode) {
				sessionLead = Math.max(sessionLead, (data.end ?? 0) - liveTime());
			}
			connectedAt = sessionTime();
			newestValueAt = connectedAt;
			newestLead = 0;
			// Synced by the NT4 client before it says it's connected
			const serverTime = nt.serverTime() ?? connectedAt;
			clockOffset = connectedAt - serverTime;
			if (server === 'ds') {
				return;
			}
			if (data.start === undefined) {
				data.setStartTime(connectedAt);
				if (!robotCode) {
					// Robot code isn't connected yet
					data.disconnect(connectedAt);
				}
			}
			if (robotCode) {
				data.connect(connectedAt);
			}
			recording?.record({ type: 'connected', liveTime: connectedAt, serverTime, server });
		} else if (wasConnected && server !== 'ds') {
			// Carry the simulator's lead through the outage so the gap keeps its duration.
			if (robotCode && newestLead > 0) {
				sessionLead += newestLead;
			}
			// The client can take up to the idle timeout to detect a dropped connection.
			const droppedAt = Math.max(newestValueAt, sessionTime() - idleTimeout);
			if (robotCode) {
				clearCameraStreams();
				clearStringChoosers();
				data.disconnect(droppedAt);
			}
			recording?.record({ type: 'status', status: 'reconnecting', liveTime: droppedAt, server });
		}

		// Data from an earlier connection means this is reconnecting, ex. after the user disconnected
		onStatus?.(connected ? 'connected' : data.start === undefined ? 'connecting' : 'reconnecting');
	});

	nt.subscribe(
		'/',
		// Local DS updates can be incremental ANSI writes. Coalescing them loses parts of the screen.
		server === 'ds' ? { all: true, periodic: 0.02 } : { periodic: 2 },
		{
			// Topics without values are listed too
			announce: ({ name: topicName, type, properties }) => {
				const name = localName(topicName);
				if (closed || isStudioEntry(name)) {
					return;
				}
				recording?.record({ type: 'announce', name, topicType: type, properties, liveTime: sessionTime() });
				if (!isSchemaType(type)) {
					data.addEntry(name, type, undefined, topicMetadata(properties));
					priority?.announce(name, type);
				}
			},
			unannounce: (topicName) => {
				if (closed) {
					return;
				}
				const name = localName(topicName);
				priority?.unannounce(name);
				const entry = data.entries.get(name);
				if (entry?.metadata['mutable'] === true) {
					data.setMetadata(entry, { ...entry.metadata, mutable: false });
				}
				if (robotCode) {
					updateCameraStreams(topicName, undefined);
					updateStringChoosers(topicName, undefined);
				}
			},
			properties: (topicName, update) => {
				const name = localName(topicName);
				if (closed || isStudioEntry(name)) {
					return;
				}
				recording?.record({ type: 'properties', name, update, liveTime: sessionTime() });
				const entry = data.entries.get(name);
				if (!entry) {
					return;
				}
				const metadata = { ...entry.metadata, ...topicMetadata(update) };
				for (const [key, value] of Object.entries(update)) {
					if (value === null) {
						delete metadata[key];
					}
				}
				data.setMetadata(entry, metadata);
			},
			value: (topicName, type, value, serverTime) => {
				const name = localName(topicName);
				if (closed || isStudioEntry(name)) {
					return;
				}
				if (robotCode && (type === 'string[]' || type === 'string')) {
					updateStringChoosers(topicName, value);
				}
				if (!remote && type === 'string[]' && robotCode) {
					updateCameraStreams(topicName, value);
				}
				if (isSchemaType(type)) {
					// Root schemas arrive through the dedicated subscriptions below.
					if (!rootSchemaPrefixes.some((path) => name.startsWith(path))) {
						receiveSchema(name, type, value, serverTime);
					}
					return;
				}
				const timestamp = recordValue(name, type, value, serverTime);

				const entry = data.addEntry(name, type);
				const decoded = toValue(entry, value, timestamp);
				if (decoded === undefined) {
					return;
				}

				priority?.value(name, decoded);
				data.addSample(entry, timestamp, decoded);
			},
		},
	);

	// The NT client may already have cached these schemas before the session subscribed to '/'.
	for (const schemaPrefix of rootSchemaPrefixes) {
		nt.subscribe(schemaPrefix, { all: true }, { value: receiveSchema });
	}

	return () => {
		closed = true;
		priority?.close();
		const stoppedAt = Math.max(newestValueAt, sessionTime());
		if (robotCode) {
			setLiveConnection(undefined);
			clearCameraStreams();
			clearStringChoosers();
			if (connected) {
				data.disconnect(stoppedAt);
			}
		}
		// Unless the session is replaced or cleared, which deletes its recording, the user disconnected
		if (server !== 'ds') {
			recording?.record({ type: 'status', status: 'disconnected', liveTime: stoppedAt, server });
		}
		nt.close();
	};
}

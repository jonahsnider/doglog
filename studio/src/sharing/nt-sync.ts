import type * as z from 'zod';
import { getSharing, subscribeDashboards } from '@/dashboards/dashboards';
import { getTreeDoc, importTree, treeSyncId } from '@/dashboards/folders';
import { syncBridge } from './bridge';
import {
	connectedRobot,
	liveLink,
	verifiedLink,
	guestScope,
	bridgeScope,
	localId,
	wireId,
	sharingScope,
} from '@/dashboards/scope';
import { getSharedDocs, receiveSharedDashboard } from '@/dashboards/sharing';
import { studioTopicPrefix } from '@/data/samples';
import type { NtClient } from '@/nt/client';
import { sessionId, userIdStore } from '@/sharing/identity';
import {
	getLocalPresence,
	getSessions,
	presenceSchema,
	type Session,
	setSessions,
	watchLocalPresence,
} from '@/sharing/presence';

// Include the robot and link lifetime so old clients ignore snapshots and stale peers cannot replay them.
const prefix = `${studioTopicPrefix}v2/`;
function activeScopes() {
	if (connectedRobot.get() === undefined) {
		return [];
	}
	return [sharingScope(), guestScope()].filter((scope) => scope !== undefined);
}

/** Changes are batched, so dragging a split or typing a name doesn't send a snapshot for every step */
const docDelay = 250;
const presenceInterval = 500;
const publishRetryDelay = 1000;

/** The topic `name`, published by this session. Values set before the server accepts it are sent once it does. */
function createPublisher(nt: NtClient, name: string, kind: 'raw' | 'string') {
	let published = false;
	let closed = false;
	let pending: string | Uint8Array | undefined;
	let retryTimer: ReturnType<typeof setTimeout> | undefined;
	const close = () => {
		closed = true;
		clearTimeout(retryTimer);
		if (published) {
			nt.unpublish(name);
		}
	};
	const publish = async () => {
		if (!nt.isConnected()) {
			return;
		}
		try {
			await nt.publish(name, kind);
		} catch {
			// A missed announcement must not strand the latest value. Disconnect disposes this publisher.
			if (!closed) {
				retryTimer = setTimeout(() => void publish(), publishRetryDelay);
			}
			return;
		}
		published = true;
		if (closed) {
			close();
		} else if (pending !== undefined) {
			nt.setValue(name, pending);
		}
	};
	void publish();

	return {
		set(value: string | Uint8Array) {
			if (published) {
				nt.setValue(name, value);
			} else {
				pending = value;
			}
		},
		close,
	};
}

type Publisher = ReturnType<typeof createPublisher>;

function parsePresence(value: unknown): z.infer<typeof presenceSchema> | undefined {
	try {
		return typeof value === 'string' ? presenceSchema.parse(JSON.parse(value)) : undefined;
	} catch {
		return undefined;
	}
}

function updateSessions(update: (sessions: Map<string, Session>) => void): void {
	const updated = new Map(getSessions('robot'));
	update(updated);
	setSessions('robot', updated);
}

/** Receive another session's dashboard or presence */
function receive(name: string, value: unknown): void {
	const [scope, id, kind, source, session] = name.slice(prefix.length).split('/');
	if (scope === undefined || !activeScopes().includes(scope) || id === undefined || source === undefined) {
		return;
	}
	if (kind === 'doc' && source !== sessionId && value instanceof Uint8Array) {
		if (id === treeSyncId()) {
			importTree(scope, value);
		} else if (/^[a-zA-Z0-9]{16}$/u.test(id)) {
			receiveSharedDashboard(scope, localId(scope, id), value);
		}
		return;
	}
	if (kind !== 'presence' || session === undefined || session === sessionId || source === userIdStore.get()) {
		return;
	}
	const sessionUserId = source;
	const otherSessionId = session;
	const displayScope = scope === guestScope() ? (bridgeScope() ?? scope) : scope;
	const dashboardId = localId(displayScope, id);
	const parsed = parsePresence(value);
	updateSessions((sessions) => {
		if (parsed) {
			sessions.set(name, { ...parsed, userId: sessionUserId, sessionId: otherSessionId, dashboardId });
		} else {
			sessions.delete(name);
		}
	});
}

/**
 * Sync shared dashboards and presence through `nt`.
 * `onConnectedChange` is called when the connection opens or drops. Returns a function that disconnects and closes `nt`.
 */
export function connectSharing(nt: NtClient, onConnectedChange: (connected: boolean) => void): () => void {
	// A new link's snapshots can arrive before its metadata, even in the same NT batch.
	// Keep the subscription open across transfers and replay only the active link.
	const guests = new Map<string, unknown>();
	const guestPrefix = `${prefix}guest:`;
	nt.subscribe(
		prefix,
		{},
		{
			value(name, _type, value) {
				if (name.startsWith(guestPrefix)) {
					guests.set(name, value);
				}
				receive(name, value);
			},
			unannounce(name) {
				guests.delete(name);
				if (getSessions('robot').has(name)) {
					updateSessions((sessions) => {
						sessions.delete(name);
					});
				}
			},
		},
	);
	function followGuest() {
		updateSessions((sessions) => {
			for (const name of sessions.keys()) {
				if (name.startsWith(guestPrefix)) {
					sessions.delete(name);
				}
			}
		});
		for (const [name, value] of guests) {
			receive(name, value);
		}
	}
	const link = liveLink.subscribe(followGuest);
	const verified = verifiedLink.subscribe(followGuest);

	const docPublishers = new Map<string, { publisher: Publisher; version: string | undefined }>();
	let docTimer: ReturnType<typeof setTimeout> | undefined;
	const sendDocs = () => {
		clearTimeout(docTimer);
		docTimer = undefined;
		if (!nt.isConnected()) {
			return;
		}
		syncBridge();
		const docs = activeScopes().flatMap((scope) => {
			const entries = getSharedDocs(scope);
			entries.push({ id: treeSyncId(), doc: getTreeDoc(scope) });
			return entries.map(({ id, doc }) => ({ id: `${scope}/${wireId(id)}`, doc }));
		});
		const ids = new Set(docs.map(({ id }) => id));
		for (const [id, { publisher }] of docPublishers) {
			if (!ids.has(id)) {
				publisher.close();
				docPublishers.delete(id);
			}
		}

		for (const { id, doc } of docs) {
			let sent = docPublishers.get(id);
			if (!sent) {
				sent = {
					publisher: createPublisher(nt, `${prefix}${id}/doc/${sessionId}`, 'raw'),
					version: undefined,
				};
				docPublishers.set(id, sent);
			}

			const version = JSON.stringify(doc.oplogFrontiers());
			if (sent.version !== version) {
				sent.version = version;
				sent.publisher.set(doc.export({ mode: 'snapshot' }));
			}
		}
	};
	const scheduleDocs = () => {
		docTimer ??= setTimeout(sendDocs, docDelay);
	};

	let presence: { name: string; publisher: Publisher; value: string | undefined } | undefined;
	const sendPresence = () => {
		if (!nt.isConnected()) {
			return;
		}
		const local = getLocalPresence();
		const scope = local && getSharing(local.dashboardId).scope;
		const path = scope !== undefined && scope === bridgeScope() ? guestScope() : scope;
		const name =
			local && path !== undefined && activeScopes().includes(path)
				? `${prefix}${path}/${wireId(local.dashboardId)}/presence/${userIdStore.get()}/${sessionId}`
				: undefined;
		if (presence?.name !== name) {
			presence?.publisher.close();
			presence =
				name === undefined ? undefined : { name, publisher: createPublisher(nt, name, 'string'), value: undefined };
		}
		if (!presence || !local) {
			return;
		}

		const value = JSON.stringify(local.presence);
		if (presence.value !== value) {
			presence.value = value;
			presence.publisher.set(value);
		}
	};
	const stopPresence = watchLocalPresence(presenceInterval, sendPresence);

	const unsubscribeDashboards = subscribeDashboards(scheduleDocs);
	let wasConnected = false;
	// Notified right away, since the data source or another window might have connected already
	nt.onConnectedChange((connected) => {
		if (connected) {
			sendDocs();
			sendPresence();
		} else if (!wasConnected) {
			// Still connecting
			return;
		}
		wasConnected = connected;
		onConnectedChange(connected);
	});

	return () => {
		clearTimeout(docTimer);
		link.unsubscribe();
		verified.unsubscribe();
		stopPresence();
		unsubscribeDashboards();
		for (const { publisher } of docPublishers.values()) {
			publisher.close();
		}
		presence?.publisher.close();
		nt.close();
		setSessions('robot', new Map());
	};
}

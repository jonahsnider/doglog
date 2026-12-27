import * as z from 'zod';
import type { NtListener, NtLivePriority, NtTopic, NtValue, ReadonlyNtClient } from '@/nt/client';
import { settingsStore } from '@/settings';
import { telemetryChannel, maxTopics, visible, topicName } from './telemetry-codec';

import { serveTelemetry as send } from './telemetry-sender';
export function serveTelemetry(
	nt: ReadonlyNtClient,
	channel: RTCDataChannel,
	report?: (stats: { degraded: boolean }) => void,
) {
	return send(nt, channel, () => settingsStore.get().reduceLiveBandwidth, report);
}
const properties = z.record(z.string(), z.unknown());
function isList(value: unknown): value is unknown[] {
	return Array.isArray(value);
}

function isValue(value: unknown): value is NtValue {
	if (
		typeof value === 'string' ||
		typeof value === 'number' ||
		typeof value === 'boolean' ||
		value instanceof Uint8Array
	) {
		return true;
	}
	if (!Array.isArray(value)) {
		return false;
	}
	const type = typeof value[0];
	return (
		value.length === 0 ||
		((type === 'number' || type === 'string' || type === 'boolean') && value.every((item) => typeof item === type))
	);
}

type Stats = { delayMs: number; degraded: boolean };
type Entry = NtTopic & { sample?: { time: number; value: NtValue } };
const announcement = z.object({ name: topicName, type: z.string().max(4096), properties });

export function createReceiver() {
	const entries = new Map<number, Entry>();
	const subscriptions = new Set<{ prefix: string; listener: NtListener }>();
	const connections = new Set<(connected: boolean) => void>();
	let offset: number | undefined;
	let priority: NtLivePriority = 'full';
	let sendPriority: (() => void) | undefined;
	let detach: (() => void) | undefined;
	function notify(name: string, call: (listener: NtListener) => void) {
		for (const { prefix, listener } of subscriptions) {
			if (name.startsWith(prefix)) {
				call(listener);
			}
		}
	}
	function apply(change: unknown) {
		if (!isList(change) || change.length !== (change[0] === '-' ? 2 : 3)) {
			return false;
		}
		const [op, arg, data]: unknown[] = change;
		if (op === '+') {
			if (typeof arg !== 'number' || !Number.isSafeInteger(arg) || entries.has(arg) || entries.size >= maxTopics) {
				return false;
			}
			const entry = announcement.parse(data);
			entries.set(arg, entry);
			notify(entry.name, (l) => l.announce?.({ ...entry, properties: { ...entry.properties } }));
			return true;
		}
		const id = typeof op === 'number' ? op : arg;
		if (typeof id !== 'number') {
			return false;
		}
		const entry = entries.get(id);
		if (!entry) {
			return false;
		}
		const { name, type } = entry;
		if (op === '-') {
			entries.delete(id);
			notify(name, (l) => l.unannounce?.(name));
		} else if (op === 'p') {
			const update = properties.parse(data);
			entry.properties = { ...entry.properties, ...update };
			for (const [key, value] of Object.entries(update)) {
				if (value === null) {
					delete entry.properties[key];
				}
			}
			notify(name, (l) => l.properties?.(name, update));
		} else if (
			typeof op === 'number' &&
			typeof arg === 'number' &&
			Number.isSafeInteger(Math.trunc(arg)) &&
			isValue(data)
		) {
			// Binary slices would otherwise keep the entire decoded batch alive.
			const value = data instanceof Uint8Array ? data.slice() : data;
			entry.sample = { time: arg, value };
			notify(name, (l) => l.value?.(name, type, value, arg));
		} else {
			return false;
		}
		return true;
	}

	const nt: ReadonlyNtClient = {
		isConnected: () => offset !== undefined,
		serverTime: () => (offset === undefined ? undefined : performance.now() * 1000 + offset),
		onConnectedChange(listener) {
			connections.add(listener);
			queueMicrotask(() => {
				if (connections.has(listener)) {
					listener(nt.isConnected());
				}
			});
			return () => {
				connections.delete(listener);
			};
		},
		subscribe(prefix, _options, listener) {
			const sub = { prefix, listener };
			subscriptions.add(sub);
			queueMicrotask(() => {
				if (!subscriptions.has(sub)) {
					return;
				}
				for (const { name, type, properties: metadata, sample } of entries.values()) {
					if (!name.startsWith(prefix)) {
						continue;
					}
					listener.announce?.({ name, type, properties: { ...metadata } });
					if (sample) {
						listener.value?.(name, type, sample.value, sample.time);
					}
				}
			});
			return () => {
				subscriptions.delete(sub);
			};
		},
		setLivePriority(next) {
			priority = next;
			sendPriority?.();
		},
		close() {
			detach?.();
			connections.clear();
			subscriptions.clear();
		},
	};

	function attach(channel: RTCDataChannel, report: (stats: Stats) => void) {
		detach?.();
		let lastPing = performance.now();
		let delayMs = 0;
		let degraded = false;
		const wire = telemetryChannel(
			channel,
			(message) => {
				if (!isList(message)) {
					wire.fail();
					return;
				}
				const [clock, echo, slow, changes]: unknown[] = message;
				if (
					message.length !== 4 ||
					(offset === undefined && echo === null) ||
					typeof clock !== 'number' ||
					!Number.isSafeInteger(Math.trunc(clock)) ||
					(echo !== null &&
						(typeof echo !== 'number' || !Number.isFinite(echo) || echo < 0 || echo > performance.now() + 10)) ||
					typeof slow !== 'boolean' ||
					!Array.isArray(changes)
				) {
					wire.fail();
					return;
				}
				const now = performance.now();
				if (typeof echo === 'number') {
					delayMs = Math.max(0, (now - echo) / 2);
				}
				if (offset === undefined) {
					offset = clock + (delayMs - now) * 1000;
					for (const listener of connections) {
						listener(true);
					}
				}
				if (echo !== null || slow !== degraded) {
					degraded = slow;
					report({ delayMs, degraded: degraded || delayMs > 500 });
				}
				for (const change of changes) {
					if (!apply(change)) {
						wire.fail();
						return;
					}
				}
			},
			() => {
				if (performance.now() - lastPing >= 1000) {
					lastPing = performance.now();
					wire.send(lastPing);
					if (offset === undefined) {
						sendPriority?.();
					}
				}
			},
			() => {
				settings.unsubscribe();
				detach = undefined;
				sendPriority = undefined;
				entries.clear();
				if (offset !== undefined) {
					offset = undefined;
					for (const listener of connections) {
						listener(false);
					}
				}
			},
		);
		detach = wire.stop;
		sendPriority = () =>
			wire.send({
				topics: priority === 'full' ? [] : priority.topics.filter(visible),
				prefixes: priority === 'full' ? [] : priority.prefixes.filter((name) => visible(name) && name !== '/'),
				reduce: settingsStore.get().reduceLiveBandwidth,
			});
		let reduce = settingsStore.get().reduceLiveBandwidth;
		const settings = settingsStore.subscribe((settingsValue) => {
			if (reduce !== settingsValue.reduceLiveBandwidth) {
				reduce = settingsValue.reduceLiveBandwidth;
				sendPriority?.();
			}
		});
		wire.send(lastPing);
		sendPriority?.();
		return wire.stop;
	}
	return { nt, attach };
}

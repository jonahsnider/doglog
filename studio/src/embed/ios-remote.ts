import { decode, encode } from '@msgpack/msgpack';
import type { NtListener, NtLivePriority, NtSubscribeOptions, ReadonlyNtClient } from '@/nt/client';
import type { NtWorkerEvent } from '@/nt/nt-worker';
import { settingsStore, updateSettings } from '@/settings';
import { decode as fromBase64, encodeBase64 } from './ios-socket';

type Subscription = { id: number; prefix: string; options: NtSubscribeOptions };
type Request = {
	client: number;
	host: string;
	subscriptions: Subscription[];
	priority?: NtLivePriority;
	/** The relay runs in the Cloud window, which doesn't get the viewer's options */
	reduceLiveBandwidth: boolean;
};
type Event = Exclude<NtWorkerEvent, { type: 'published' }> | { type: 'revoked' };

declare const webkit: { messageHandlers: { relay: { postMessage(data: object): void } } };

function post(data: object) {
	// oxlint-disable-next-line unicorn/require-post-message-target-origin -- Native script handler
	webkit.messageHandlers.relay.postMessage(data);
}

// The native window keeps the latest request so either page can finish loading first.
export function remoteBridge(open: (host: string, onRevoked: () => void) => ReadonlyNtClient) {
	let active: { client: number; nt: ReadonlyNtClient; subscriptions: Map<number, () => void> } | undefined;
	return (request: Request | null) => {
		if (active && active.client !== request?.client) {
			active.nt.close();
			active = undefined;
		}
		if (!request) {
			return;
		}
		const { client, host, subscriptions, priority, reduceLiveBandwidth } = request;
		if (settingsStore.get().reduceLiveBandwidth !== reduceLiveBandwidth) {
			updateSettings({ reduceLiveBandwidth });
		}
		let batch: Event[] = [];
		function send(event: Event) {
			if (batch.length === 0) {
				queueMicrotask(() => {
					post({ client, events: encodeBase64(encode(batch)) });
					batch = [];
				});
			}
			batch.push(event);
		}
		if (!active) {
			const nt = open(host, () => send({ type: 'revoked' }));
			active = { client, nt, subscriptions: new Map() };
			nt.onConnectedChange((connected) => send({ type: 'connected', client, connected, serverTime: nt.serverTime() }));
		}
		for (const [id, stop] of active.subscriptions) {
			if (!subscriptions.some((s) => s.id === id)) {
				stop();
				active.subscriptions.delete(id);
			}
		}
		for (const { id: subscription, prefix, options } of subscriptions) {
			if (active.subscriptions.has(subscription)) {
				continue;
			}
			active.subscriptions.set(
				subscription,
				active.nt.subscribe(prefix, options, {
					announce: (topic) => send({ type: 'announce', subscription, topic }),
					unannounce: (name) => send({ type: 'unannounce', subscription, name }),
					properties: (name, update) => send({ type: 'properties', subscription, name, update }),
					value: (name, topicType, value, serverTime) =>
						send({ type: 'value', subscription, name, topicType, value, serverTime }),
				}),
			);
		}
		if (priority !== undefined) {
			active.nt.setLivePriority(priority);
		}
	};
}

let nextId = 0;
let receive: ((client: number, events: string | null) => void) | undefined;

export function remoteEvents(client: number, events: string | null) {
	receive?.(client, events);
}

export function openIosRemote(host: string, onRevoked: () => void): ReadonlyNtClient {
	const client = ++nextId;
	const connections = new Set<(connected: boolean) => void>();
	const subscriptions = new Map<number, Subscription & { listener: NtListener }>();
	let priority: NtLivePriority | undefined;
	let connected = false;
	let offset: number | undefined;
	let queued = false;
	let reduce = settingsStore.get().reduceLiveBandwidth;
	const settings = settingsStore.subscribe(({ reduceLiveBandwidth }) => {
		if (reduce !== reduceLiveBandwidth) {
			reduce = reduceLiveBandwidth;
			update();
		}
	});
	function update() {
		if (!queued) {
			queued = true;
			queueMicrotask(flush);
		}
	}
	function flush() {
		queued = false;
		if (receive !== handle) {
			return;
		}
		const request: Request = {
			client,
			host,
			subscriptions: [...subscriptions.values()].map(({ id, prefix, options }) => ({ id, prefix, options })),
			...(priority !== undefined && { priority }),
			reduceLiveBandwidth: reduce,
		};
		post(request);
	}
	function handle(id: number, events: string | null) {
		if (id !== client) {
			return;
		}
		// The paired Cloud page sends only batches created by remoteBridge.
		const batch =
			events === null
				? [{ type: 'connected', connected: false, client, serverTime: undefined } as const]
				: // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Both ends of the bridge run this module
					(decode(fromBase64(events)) as Event[]);
		for (const event of batch) {
			if (receive !== handle) {
				break;
			}
			if (event.type === 'revoked') {
				onRevoked();
				break;
			}
			if (event.type === 'connected') {
				connected = event.connected;
				offset =
					connected && typeof event.serverTime === 'number' ? performance.now() * 1000 - event.serverTime : undefined;
				for (const listener of connections) {
					listener(connected);
				}
				continue;
			}
			const listener = subscriptions.get(event.subscription)?.listener;
			switch (event.type) {
				case 'announce':
					listener?.announce?.(event.topic);
					break;
				case 'unannounce':
					listener?.unannounce?.(event.name);
					break;
				case 'properties':
					listener?.properties?.(event.name, event.update);
					break;
				case 'value':
					listener?.value?.(event.name, event.topicType, event.value, event.serverTime);
					break;
			}
		}
	}
	receive = handle;
	update();
	return {
		isConnected: () => connected,
		serverTime: () => (offset === undefined ? undefined : performance.now() * 1000 - offset),
		onConnectedChange(listener) {
			connections.add(listener);
			queueMicrotask(() => {
				if (connections.has(listener)) {
					listener(connected);
				}
			});
			return () => {
				connections.delete(listener);
			};
		},
		subscribe(prefix, options, listener) {
			const id = ++nextId;
			subscriptions.set(id, { id, prefix, options, listener });
			update();
			return () => {
				if (subscriptions.delete(id)) {
					update();
				}
			};
		},
		setLivePriority(value) {
			priority = value;
			update();
		},
		close() {
			settings.unsubscribe();
			connections.clear();
			subscriptions.clear();
			if (receive === handle) {
				receive = undefined;
				post({ client });
			}
		},
	};
}

export function requestIosRemote(host: string) {
	post({ connect: host });
}

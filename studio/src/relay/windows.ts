import { createId } from '@doglog/dashboards/lib/random-id';
import type { NtListener, NtLivePriority, NtTopic, NtValue, ReadonlyNtClient } from '@/nt/client';
import { relayError, relayProvider, type RelayStats } from './state';

type Priority = Exclude<NtLivePriority, 'full'>;
type Change =
	| ['announce', NtTopic]
	| ['unannounce', string]
	| ['properties', string, Record<string, unknown>]
	| ['value', string, string, NtValue, number];
type Message =
	| { type: 'ready'; id: string }
	| { type: 'priority'; id: string; priority: Priority }
	| {
			type: 'data';
			id: string;
			target?: string;
			offset: number | undefined;
			changes: Change[];
			stats?: { provider: RelayStats | undefined; error: string | undefined };
	  };

// performance.now() starts at a different time in each window.
const now = () => (performance.timeOrigin + performance.now()) * 1000;

export function shareViewer(key: string, open: () => ReadonlyNtClient): ReadonlyNtClient {
	if (typeof BroadcastChannel === 'undefined' || globalThis.navigator?.locks === undefined) {
		return open();
	}
	const group = `doglog-studio:relay:${key}`;
	const channel = new BroadcastChannel(group);
	const id = createId();
	const controller = new AbortController();
	const { signal } = controller;
	const lifetime = new Promise<void>((resolve) => {
		signal.addEventListener('abort', () => resolve());
	});
	const priorities = new Map<string, Priority>();
	const topics = new Map<string, NtTopic>();
	const values = new Map<string, Extract<Change, ['value', ...unknown[]]>>();
	const subscriptions = new Set<{ prefix: string; listener: NtListener; ready: boolean }>();
	const connections = new Set<(connected: boolean) => void>();
	let priority: Priority = { topics: [], prefixes: [] };
	let source: ReadonlyNtClient | undefined;
	let leader: string | undefined;
	let offset: number | undefined;
	let pending: Change[] = [];
	let active = false;

	function send(message: Message) {
		if (!signal.aborted) {
			// oxlint-disable-next-line unicorn/require-post-message-target-origin -- Broadcast channels have no origin argument
			channel.postMessage(message);
		}
	}
	function connect(next: number | undefined) {
		const changed = (offset === undefined) !== (next === undefined);
		offset = next;
		if (next === undefined) {
			topics.clear();
			values.clear();
		}
		if (changed) {
			for (const listener of connections) {
				listener(next !== undefined);
			}
		}
	}
	function notify(name: string, call: (listener: NtListener) => void) {
		for (const sub of subscriptions) {
			if (sub.ready && name.startsWith(sub.prefix)) {
				call(sub.listener);
			}
		}
	}
	function apply(change: Change) {
		const [op, arg] = change;
		const name = typeof arg === 'string' ? arg : arg.name;
		switch (op) {
			case 'announce':
				topics.set(name, arg);
				values.delete(name);
				notify(name, (l) => l.announce?.(arg));
				break;
			case 'unannounce':
				topics.delete(name);
				values.delete(name);
				notify(name, (l) => l.unannounce?.(arg));
				break;
			case 'properties': {
				const topic = topics.get(name);
				if (topic) {
					const properties = { ...topic.properties, ...change[2] };
					for (const [property, value] of Object.entries(change[2])) {
						if (value === null) {
							delete properties[property];
						}
					}
					topics.set(name, { ...topic, properties });
					notify(name, (l) => l.properties?.(name, change[2]));
				}
				break;
			}
			case 'value':
				values.set(name, change);
				notify(name, (l) => l.value?.(name, change[2], change[3], change[4]));
				break;
		}
	}
	function broadcast(changes: Change[], target?: string) {
		const stats =
			changes.length === 0 || target !== undefined
				? { provider: relayProvider.get(), error: relayError.get() }
				: undefined;
		send({ type: 'data', id, target, offset, changes, stats });
	}
	const sendStats = () => broadcast([]);
	function forward(change: Change) {
		apply(change);
		if (priorities.size === 0) {
			return;
		}
		if (pending.length === 0) {
			queueMicrotask(() => {
				if (pending.length > 0) {
					broadcast(pending);
				}
				pending = [];
			});
		}
		pending.push(change);
	}
	function updatePriority() {
		if (!source) {
			if (active) {
				send({ type: 'priority', id, priority });
			}
			return;
		}
		const all = [priority, ...priorities.values()];
		source.setLivePriority({
			topics: [...new Set(all.flatMap((p) => p.topics))],
			prefixes: [...new Set(all.flatMap((p) => p.prefixes))],
		});
	}
	function receive({ data }: MessageEvent<Message>) {
		if (signal.aborted) {
			return;
		}
		if (data.type === 'priority') {
			if (!source) {
				return;
			}
			if (!priorities.has(data.id)) {
				const changes: Change[] = [];
				for (const topic of topics.values()) {
					changes.push(['announce', topic]);
				}
				broadcast([...changes, ...values.values()], data.id);
				// The browser also releases the window's lock after an abrupt exit.
				void navigator.locks
					.request(`${group}:${data.id}`, { signal }, () => {
						if (priorities.delete(data.id)) {
							updatePriority();
						}
					})
					.catch(ignoreAbort);
			}
			priorities.set(data.id, data.priority);
			updatePriority();
		} else if (!source && data.type === 'ready') {
			leader = undefined;
			connect(undefined);
			updatePriority();
		} else if (!source && data.type === 'data') {
			if (data.target === id) {
				leader = data.id;
			} else if (data.target !== undefined || leader !== data.id) {
				return;
			}
			connect(data.offset);
			if (data.stats) {
				relayProvider.set(data.stats.provider);
				relayError.set(data.stats.error);
			}
			for (const change of data.changes) {
				apply(change);
			}
		}
	}
	function ignoreAbort(error: unknown) {
		if (!signal.aborted) {
			throw error;
		}
	}
	async function lead() {
		if (signal.aborted) {
			return;
		}
		connect(undefined);
		relayProvider.set(undefined);
		relayError.set(undefined);
		source = open();
		updatePriority();
		send({ type: 'ready', id });

		const provider = relayProvider.subscribe(sendStats);
		const error = relayError.subscribe(sendStats);
		signal.addEventListener('abort', () => {
			provider.unsubscribe();
			error.unsubscribe();
			source?.close();
		});
		source.onConnectedChange((connected) => {
			const clock = source?.serverTime();
			if (!connected) {
				pending = [];
			}
			connect(connected && clock !== undefined ? clock - now() : undefined);
			broadcast([]);
		});
		source.subscribe(
			'/',
			{ all: true },
			{
				announce: (topic) => forward(['announce', topic]),
				unannounce: (name) => forward(['unannounce', name]),
				properties: (name, update) => forward(['properties', name, update]),
				value: (name, type, value, time) => forward(['value', name, type, value, time]),
			},
		);
		await lifetime;
	}
	channel.addEventListener('message', receive);
	void navigator.locks
		.request(`${group}:${id}`, { signal }, () => {
			if (signal.aborted) {
				return lifetime;
			}
			active = true;
			updatePriority();
			void navigator.locks.request(group, { signal }, lead).catch(ignoreAbort);
			return lifetime;
		})
		.catch(ignoreAbort);

	return {
		isConnected: () => offset !== undefined,
		serverTime: () => (offset === undefined ? undefined : now() + offset),
		onConnectedChange(listener) {
			connections.add(listener);
			queueMicrotask(() => {
				if (connections.has(listener)) {
					listener(offset !== undefined);
				}
			});
			return () => {
				connections.delete(listener);
			};
		},
		subscribe(prefix, _options, listener) {
			const sub = { prefix, listener, ready: false };
			subscriptions.add(sub);
			queueMicrotask(() => {
				if (!subscriptions.has(sub)) {
					return;
				}
				sub.ready = true;
				for (const topic of topics.values()) {
					if (topic.name.startsWith(prefix)) {
						listener.announce?.(topic);
					}
				}
				for (const [, name, type, value, time] of values.values()) {
					if (name.startsWith(prefix)) {
						listener.value?.(name, type, value, time);
					}
				}
			});
			return () => {
				subscriptions.delete(sub);
			};
		},
		setLivePriority(next) {
			priority = next === 'full' ? { topics: [], prefixes: [] } : next;
			updatePriority();
		},
		close() {
			if (signal.aborted) {
				return;
			}
			connections.clear();
			subscriptions.clear();
			controller.abort();
			channel.close();
			connect(undefined);
		},
	};
}

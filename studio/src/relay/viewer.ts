import { createAtom } from '@tanstack/store';
import type { NtLivePriority, ReadonlyNtClient } from '@/nt/client';
import { cloudSessionStore } from '@/cloud/session';
import { relayProvider, relayError, relayRobots, remoteId, relaySupported, type RelayRobot } from './state';
import { shareViewer } from './windows';
import { createReceiver } from './telemetry';

export type Viewer = { linkId: RelayRobot['id']; session: string; receiver: ReturnType<typeof createReceiver> };
export const viewer = createAtom<Viewer | undefined>(undefined);
export const authorizedGroup = createAtom<string | undefined>(undefined);

/** Restoration may precede Cloud sign-in. Preserve subscriptions across authorization changes. */
export function openRemote(host: string, onRevoked: () => void): ReadonlyNtClient {
	const id = remoteId(host);
	const session = crypto.randomUUID();
	let membership = cloudSessionStore.get()?.membershipId;
	let source: ReadonlyNtClient | undefined;
	let group: string | undefined;
	let closed = false;
	let priority: NtLivePriority = { topics: [], prefixes: [] };
	const connections = new Set<(connected: boolean) => void>();
	const subscriptions = new Set<(client: ReadonlyNtClient) => void>();
	function reset() {
		const wasConnected = source?.isConnected();
		source?.close();
		source = undefined;
		group = undefined;
		relayProvider.set(undefined);
		relayError.set(undefined);
		if (wasConnected === true) {
			for (const listener of connections) {
				listener(false);
			}
		}
	}
	function refresh() {
		if (closed) {
			return;
		}
		const current = cloudSessionStore.get()?.membershipId;
		membership ??= current;
		const robots = relayRobots.get();
		const robot = robots?.find((r) => r.id === id);
		if (
			id === undefined ||
			!relaySupported ||
			membership !== current ||
			(robots !== undefined && robot?.enabled !== true)
		) {
			reset();
			onRevoked();
			return;
		}
		const next = authorizedGroup.get();
		if (next === undefined || !robot || !current) {
			reset();
			return;
		}
		if (group === next) {
			return;
		}
		reset();
		group = next;
		source = shareViewer(`${next}:${id}`, () => {
			const receiver = createReceiver();
			const state = { linkId: robot.id, session, receiver };
			viewer.set(state);
			return {
				...receiver.nt,
				close() {
					if (viewer.get() === state) {
						viewer.set(undefined);
					}
					receiver.nt.close();
				},
			};
		});
		source.onConnectedChange((connected) => {
			for (const listener of connections) {
				listener(connected);
			}
		});
		for (const subscribe of subscriptions) {
			subscribe(source);
		}
		source.setLivePriority(priority);
	}
	const watches = [
		cloudSessionStore.subscribe(refresh),
		relayRobots.subscribe(refresh),
		authorizedGroup.subscribe(refresh),
	];
	queueMicrotask(refresh);
	return {
		isConnected: () => source?.isConnected() ?? false,
		serverTime: () => source?.serverTime(),
		onConnectedChange(listener) {
			connections.add(listener);
			queueMicrotask(() => {
				if (connections.has(listener) && source?.isConnected() !== true) {
					listener(false);
				}
			});
			return () => {
				connections.delete(listener);
			};
		},
		subscribe(prefix, options, listener) {
			let stop: (() => void) | undefined;
			const listen = (client: ReadonlyNtClient) => {
				stop = client.subscribe(prefix, options, listener);
			};
			subscriptions.add(listen);
			if (source) {
				listen(source);
			}
			return () => {
				subscriptions.delete(listen);
				stop?.();
			};
		},
		setLivePriority(value) {
			priority = value;
			source?.setLivePriority(value);
		},
		close() {
			closed = true;
			for (const watch of watches) {
				watch.unsubscribe();
			}
			connections.clear();
			subscriptions.clear();
			reset();
		},
	};
}

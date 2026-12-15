import type { NtClient, NtListener, NtLivePriority, NtSubscribeOptions } from '@/nt/client';

/** Notify listeners on a microtask, like the local NT client. */
export function fakeNt() {
	const subscriptions = new Map<string, { options: NtSubscribeOptions; listener: NtListener }>();
	const state: { priority: NtLivePriority | undefined } = { priority: undefined };
	const nt: NtClient = {
		isConnected: () => true,
		serverTime: () => 1,
		onConnectedChange(listener) {
			queueMicrotask(() => listener(true));
			return () => {};
		},
		subscribe(prefix, options, listener) {
			subscriptions.set(prefix, { options, listener });
			return () => {
				subscriptions.delete(prefix);
			};
		},
		setLivePriority(value) {
			state.priority = value;
		},
		publish: () => Promise.resolve(),
		setValue: () => {},
		unpublish: () => {},
		close: () => {},
	};
	return { nt, subscriptions, state };
}

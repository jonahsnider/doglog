// oxlint-disable landmines/no-test-doubles -- Node has no native WebKit script message handler.
import { expect, test, vi } from 'vite-plus/test';
import type { NtListener } from '@/nt/client';
import { fakeNt } from '@/data/fake-nt';
import { settingsStore, updateSettings } from '@/settings';
import { openIosRemote, remoteBridge, remoteEvents } from './ios-remote';

function pairPages() {
	const { nt, subscriptions, state } = fakeNt();
	const open = vi.fn<Parameters<typeof remoteBridge>[0]>(() => nt);
	const bridge = remoteBridge(open);
	const close = vi.spyOn(nt, 'close');
	function postMessage(
		data: NonNullable<Parameters<typeof bridge>[0]> | { client: number; events: string } | { client: number },
	) {
		if ('events' in data) {
			remoteEvents(data.client, data.events);
		} else {
			bridge('host' in data ? data : null);
		}
	}
	vi.stubGlobal('webkit', { messageHandlers: { relay: { postMessage } } });
	return { open, close, state, subscriptions };
}

test('round trips read-only subscriptions and cancels the active viewer on revocation', async ({ onTestFinished }) => {
	const { open, close, state, subscriptions } = pairPages();
	const revoked = vi.fn<() => void>(() => viewer.close());
	const viewer = openIosRemote('relay:link:Robot', revoked);
	onTestFinished(() => {
		viewer.close();
		vi.unstubAllGlobals();
	});
	const value = vi.fn<NonNullable<NtListener['value']>>();
	const properties = vi.fn<NonNullable<NtListener['properties']>>();
	const unsubscribe = viewer.subscribe('/', {}, { value, properties });
	viewer.setLivePriority({ topics: ['/A'], prefixes: [] });
	await Promise.resolve();
	expect(open).toHaveBeenCalledTimes(1);
	expect(viewer).not.toHaveProperty('publish');
	expect(state.priority).toEqual({ topics: ['/A'], prefixes: [] });
	const listener = subscriptions.get('/')!.listener;
	const bytes = new Uint8Array([0, 255, 128]);
	listener.value?.('/A', 'raw', bytes, 1234567);
	listener.properties?.('/A', { unit: null });
	await Promise.resolve();
	await Promise.resolve();
	expect(viewer.isConnected()).toBe(true);
	expect(value).toHaveBeenCalledWith('/A', 'raw', bytes, 1234567);
	expect(properties).toHaveBeenCalledWith('/A', { unit: null });
	unsubscribe();
	await Promise.resolve();
	expect(subscriptions.size).toBe(0);
	open.mock.calls[0]![1]();
	await Promise.resolve();
	expect(revoked).toHaveBeenCalledOnce();
	expect(close).toHaveBeenCalledOnce();
});

test('ignores a queued revocation after the user switches robots', async ({ onTestFinished }) => {
	const { open } = pairPages();
	const firstRevoked = vi.fn<() => void>();
	const nextRevoked = vi.fn<() => void>();
	const first = openIosRemote('relay:first:Atlas', firstRevoked);
	await Promise.resolve();
	open.mock.calls[0]![1]();
	first.close();
	const next = openIosRemote('relay:next:Nova', nextRevoked);
	onTestFinished(() => {
		next.close();
		vi.unstubAllGlobals();
	});
	await Promise.resolve();
	expect(open).toHaveBeenCalledTimes(2);
	expect(firstRevoked).not.toHaveBeenCalled();
	expect(nextRevoked).not.toHaveBeenCalled();
	open.mock.calls[1]![1]();
	await Promise.resolve();
	expect(nextRevoked).toHaveBeenCalledOnce();
});

test('the relay follows Reduce live bandwidth when it changes during a session', async ({ onTestFinished }) => {
	const bridge = vi.fn<(request: { reduceLiveBandwidth?: boolean }) => void>();
	vi.stubGlobal('webkit', { messageHandlers: { relay: { postMessage: bridge } } });
	const viewer = openIosRemote('relay:link:Robot', () => {});
	onTestFinished(() => {
		viewer.close();
		updateSettings({ reduceLiveBandwidth: false });
		vi.unstubAllGlobals();
	});
	await Promise.resolve();
	expect(bridge).toHaveBeenLastCalledWith(expect.objectContaining({ reduceLiveBandwidth: false }));
	updateSettings({ reduceLiveBandwidth: true });
	await Promise.resolve();
	expect(bridge).toHaveBeenCalledTimes(2);
	expect(bridge).toHaveBeenLastCalledWith(expect.objectContaining({ reduceLiveBandwidth: true }));

	// The Cloud window has its own settings
	updateSettings({ reduceLiveBandwidth: false });
	const { nt } = fakeNt();
	const receive = remoteBridge(() => nt);
	receive({ client: 1, host: 'relay:link:Robot', subscriptions: [], reduceLiveBandwidth: true });
	expect(settingsStore.get().reduceLiveBandwidth).toBe(true);
	receive(null);
});

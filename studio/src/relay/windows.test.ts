import { expect, test, vi } from 'vite-plus/test';
import { fakeNt } from '@/data/fake-nt';
import type { NtListener } from '@/nt/client';
import { shareViewer } from './windows';

test('a late window receives the latest sample, current properties and live changes on the server clock', async ({
	onTestFinished,
}) => {
	const { nt, subscriptions } = fakeNt();
	nt.serverTime = () => performance.now() * 1000 + 1e9;
	let opened = 0;
	const open = () => {
		opened++;
		return nt;
	};
	const owner = shareViewer('replay', open);
	onTestFinished(() => owner.close());
	await expect.poll(owner.isConnected).toBe(true);
	const listener = subscriptions.get('/')!.listener;
	listener.announce?.({ name: '/A', type: 'double', properties: { old: true } });
	listener.properties?.('/A', { old: null, unit: 'm' });
	listener.value?.('/A', 'double', 1, 100);
	listener.value?.('/A', 'double', 2, 200);
	const follower = shareViewer('replay', open);
	onTestFinished(() => follower.close());
	const value = vi.fn<NonNullable<NtListener['value']>>();
	const announce = vi.fn<NonNullable<NtListener['announce']>>();
	let removed!: (name: string) => void;
	const removal = new Promise<string>((resolve) => {
		removed = resolve;
	});
	await new Promise<void>((resolve) => {
		follower.subscribe(
			'/A',
			{},
			{
				announce,
				value(...args) {
					value(...args);
					resolve();
				},
				unannounce: removed,
			},
		);
	});
	expect(value.mock.calls).toEqual([['/A', 'double', 2, 200]]);
	expect(announce).toHaveBeenCalledWith({ name: '/A', type: 'double', properties: { unit: 'm' } });
	expect(opened).toBe(1);
	expect(Math.abs(follower.serverTime()! - nt.serverTime()!)).toBeLessThan(10000);
	listener.value?.('/A', 'double', 3, 300);
	listener.unannounce?.('/A');
	expect(await removal).toBe('/A');
	expect(value).toHaveBeenLastCalledWith('/A', 'double', 3, 300);
	const replay = vi.fn<() => void>();
	follower.subscribe('/', {}, { announce: replay, value: replay });
	await Promise.resolve();
	expect(replay).not.toHaveBeenCalled();
});

test('each window contributes targeted priorities until it leaves, including across ownership changes', async ({
	onTestFinished,
}) => {
	const first = fakeNt();
	const second = fakeNt();
	const close = vi.fn<() => void>();
	const owner = shareViewer('priority', () => ({ ...first.nt, close }));
	onTestFinished(() => owner.close());
	owner.setLivePriority({ topics: ['/A'], prefixes: [] });
	await expect.poll(owner.isConnected).toBe(true);
	const follower = shareViewer('priority', () => second.nt);
	onTestFinished(() => follower.close());
	follower.setLivePriority({ topics: ['/A', '/B'], prefixes: ['/C/'] });
	await expect.poll(() => first.state.priority).toEqual({ topics: ['/A', '/B'], prefixes: ['/C/'] });
	follower.setLivePriority('full');
	await expect.poll(() => first.state.priority).toEqual({ topics: ['/A'], prefixes: [] });
	follower.setLivePriority({ topics: ['/B'], prefixes: [] });
	await expect.poll(() => first.state.priority).toEqual({ topics: ['/A', '/B'], prefixes: [] });
	owner.close();
	await expect.poll(() => second.state.priority).toEqual({ topics: ['/B'], prefixes: [] });
	expect(close).toHaveBeenCalledTimes(1);
	const third = shareViewer('priority', () => first.nt);
	onTestFinished(() => third.close());
	third.setLivePriority({ topics: ['/D'], prefixes: [] });
	await expect.poll(() => second.state.priority).toEqual({ topics: ['/B', '/D'], prefixes: [] });
	third.close();
	await expect.poll(() => second.state.priority).toEqual({ topics: ['/B'], prefixes: [] });
});

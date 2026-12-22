import type { NtListener } from '@/nt/client';
import { afterEach, expect, test, vi } from 'vite-plus/test';
import { encode } from '@msgpack/msgpack';
import { fakeNt } from '@/data/fake-nt';
import { settingsStore, updateSettings } from '@/settings';
import { createReceiver, serveTelemetry } from './telemetry';

class Channel extends EventTarget {
	bufferedAmount = 0;
	sent = 0;
	delay = 0;
	closed = false;
	peer?: Channel;
	send(bytes: Uint8Array<ArrayBuffer>) {
		this.sent++;
		const deliver = () => {
			this.peer?.dispatchEvent(new MessageEvent('message', { data: bytes.buffer }));
		};
		if (this.delay > 0) {
			setTimeout(deliver, this.delay);
		} else {
			deliver();
		}
	}
	close() {
		this.closed = true;
		this.dispatchEvent(new Event('close'));
	}
}
function channelPair() {
	const a = new Channel();
	const b = new Channel();
	a.peer = b;
	b.peer = a;
	return { a, b };
}
const initial = settingsStore.get().reduceLiveBandwidth;
const stops: (() => void)[] = [];
afterEach(() => {
	for (const stop of stops.splice(0)) {
		stop();
	}
	vi.useRealTimers();
	updateSettings({ reduceLiveBandwidth: initial });
});

function connect(receiver = createReceiver(), delay = 0) {
	vi.useFakeTimers();
	const { nt, subscriptions, state } = fakeNt();
	const { a, b } = channelPair();
	a.delay = delay;
	b.delay = delay;
	const sender = vi.fn<(stats: { degraded: boolean }) => void>();
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Only the data channel methods used by the protocol
	const stop = serveTelemetry(nt, a as unknown as RTCDataChannel, sender);
	const report = vi.fn<(stats: { delayMs: number; degraded: boolean }) => void>();
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Same channel stub on the viewer
	const detach = receiver.attach(b as unknown as RTCDataChannel, report);
	stops.push(stop, detach);
	if (delay > 0) {
		vi.advanceTimersByTime(delay);
	}
	const listener = subscriptions.get('/')!.listener;
	const value = vi.fn<NonNullable<NtListener['value']>>();
	receiver.nt.subscribe('/', {}, { value });
	return { a, b, receiver, state, listener, value, report, sender, subscriptions, stop, detach };
}

test('replays visible metadata and latest values, including fragmented schemas, with robot timestamps', async () => {
	const { a, receiver, listener, value } = connect();
	await Promise.resolve();
	const schema = '/.schema/struct:Pair';
	const bytes = new Uint8Array(800000).fill(42);
	for (const name of [schema, '/DogLogStudio/v2/secret', '/CameraPublisher/Front/streams']) {
		listener.announce?.({ name, type: 'structschema', properties: {} });
		listener.value?.(name, 'structschema', bytes, 100);
	}
	listener.announce?.({ name: '/A', type: 'double[]', properties: { unit: 'm', old: true } });
	listener.value?.('/A', 'double[]', [1, 2], 1234);
	listener.value?.('/A', 'double[]', [2, 3], 5678);
	listener.properties?.('/A', { old: null });
	vi.advanceTimersByTime(20);
	expect(a.sent).toBeGreaterThan(1);
	expect(value).toHaveBeenCalledTimes(3);
	expect(value.mock.calls[0]?.[2]).toEqual(bytes);
	expect(value).toHaveBeenNthCalledWith(2, '/A', 'double[]', [1, 2], 1234);
	expect(value).toHaveBeenNthCalledWith(3, '/A', 'double[]', [2, 3], 5678);
	const announce = vi.fn<NonNullable<NtListener['announce']>>();
	const replay = vi.fn<NonNullable<NtListener['value']>>();
	receiver.nt.subscribe('/A', {}, { announce, value: replay });
	await Promise.resolve();
	expect(announce).toHaveBeenCalledWith({ name: '/A', type: 'double[]', properties: { unit: 'm' } });
	expect(replay).toHaveBeenCalledTimes(1);
	expect(replay).toHaveBeenCalledWith('/A', 'double[]', [2, 3], 5678);
	expect(receiver.nt).not.toHaveProperty('publish');
});

test('prioritizes the dashboard and sends the latest background sample at reduced rate', async () => {
	const { receiver, state, listener, value } = connect();
	await Promise.resolve();
	updateSettings({ reduceLiveBandwidth: true });
	receiver.nt.setLivePriority({ topics: ['/A', '/DogLogStudio/private'], prefixes: ['/Group/'] });
	vi.advanceTimersByTime(100);
	expect(state.priority).toEqual({ topics: ['/A'], prefixes: ['/Group/'] });
	for (const name of ['/A', '/Group/B', '/C']) {
		listener.announce?.({ name, type: 'double', properties: {} });
		for (let i = 1; i <= 3; i++) {
			listener.value?.(name, 'double', i, i);
		}
	}
	vi.advanceTimersByTime(20);
	expect(value).toHaveBeenCalledTimes(7);
	vi.advanceTimersByTime(2000);
	expect(value).toHaveBeenCalledTimes(8);
	expect(value).toHaveBeenLastCalledWith('/C', 'double', 3, 3);
});

test('coalesces congestion and detects stalls even when the robot is idle', async () => {
	const { a, receiver, listener, value, report, sender, subscriptions } = connect();
	await Promise.resolve();
	listener.announce?.({ name: '/A', type: 'double', properties: {} });
	vi.advanceTimersByTime(12000);
	expect(receiver.nt.isConnected()).toBe(true);
	a.bufferedAmount = 1000000;
	for (let i = 0; i < 5000; i++) {
		listener.value?.('/A', 'double', i, i);
	}
	vi.advanceTimersByTime(500);
	expect(sender).toHaveBeenLastCalledWith({ degraded: true });
	a.bufferedAmount = 0;
	vi.advanceTimersByTime(20);
	expect(value).toHaveBeenCalledTimes(1);
	expect(value).toHaveBeenCalledWith('/A', 'double', 4999, 4999);
	expect(report).toHaveBeenLastCalledWith(expect.objectContaining({ degraded: true }));
	vi.advanceTimersByTime(20);
	expect(sender).toHaveBeenLastCalledWith({ degraded: false });
	a.bufferedAmount = 1000000;
	vi.advanceTimersByTime(12000);
	expect(receiver.nt.isConnected()).toBe(false);
	expect(a.closed).toBe(true);
	expect(subscriptions.size).toBe(0);
});

test('a new provider resets the clock and catalog while preserving subscribers', async () => {
	const { receiver, value, listener, detach } = connect();
	await Promise.resolve();
	listener.announce?.({ name: '/A', type: 'double', properties: {} });
	listener.value?.('/A', 'double', 1, 1);
	vi.advanceTimersByTime(2000);
	expect(receiver.nt.serverTime()).toBeGreaterThan(1000000);
	detach();
	expect(receiver.nt.serverTime()).toBeUndefined();
	const next = connect(receiver);
	const announce = vi.fn<NonNullable<NtListener['announce']>>();
	receiver.nt.subscribe('/', {}, { announce });
	await Promise.resolve();
	expect(announce).not.toHaveBeenCalled();
	next.listener.announce?.({ name: '/B', type: 'double', properties: {} });
	next.listener.value?.('/B', 'double', 2, 2);
	vi.advanceTimersByTime(20);
	expect(receiver.nt.serverTime()).toBeLessThan(100000);
	expect(value).toHaveBeenLastCalledWith('/B', 'double', 2, 2);
});

test('closes on invalid priority requests before changing robot subscriptions', () => {
	const { a, b, state } = connect();
	b.send(Uint8Array.of(0, ...encode({ topics: [], prefixes: ['/'], reduce: false })));
	vi.advanceTimersByTime(100);
	expect(a.closed).toBe(true);
	expect(state.priority).toEqual({ topics: [], prefixes: [] });
});

test('estimates one-way delay without the time waiting to flush a batch', () => {
	const { receiver, report } = connect(createReceiver(), 35);
	vi.advanceTimersByTime(40);
	expect(report).toHaveBeenCalledWith({ delayMs: 35, degraded: false });
	expect(receiver.nt.serverTime()).toBeCloseTo(35001);
});

test('rejects internal announcements from a provider', () => {
	const { receiver, a, b } = connect();
	const announce = vi.fn<NonNullable<NtListener['announce']>>();
	receiver.nt.subscribe('/', {}, { announce });
	vi.advanceTimersByTime(20);
	a.send(
		Uint8Array.of(
			0,
			...encode([15000, null, false, [['+', 1, { type: 'raw', name: '/DogLogStudio/v2/secret', properties: {} }]]]),
		),
	);
	expect(b.closed).toBe(true);
	expect(announce).not.toHaveBeenCalled();
	expect(receiver.nt.isConnected()).toBe(false);
});

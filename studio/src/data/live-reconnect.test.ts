import { expect, test, vi } from 'vite-plus/test';
import { DataLogWriter } from 'wpilog-parser';
import { createDataSet, setVisibleData } from '@/data/data-store';
import { connectLive } from '@/data/live-source';
import { parseLog } from '@/data/log-reader';
import { Recorder } from '@/data/recorder';
import { getTimeline, resetTimeline } from '@/timeline/timeline';
import { fakeNt } from './fake-nt';

test('a reconnect after accelerated simulation advances live and recorded samples', async ({ onTestFinished }) => {
	vi.useFakeTimers({ toFake: ['performance'] });
	// oxlint-disable-next-line landmines/no-test-doubles -- Publish each batch on a microtask in Node.
	vi.stubGlobal('requestAnimationFrame', queueMicrotask);
	onTestFinished(() => {
		resetTimeline(undefined);
		setVisibleData([]);
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});
	const writer = new DataLogWriter();
	const data = createDataSet();
	resetTimeline({ type: 'live', host: 'localhost', status: 'connected' });
	setVisibleData([data], true);
	const { nt, subscriptions } = fakeNt();
	let connected!: (value: boolean) => void;
	nt.onConnectedChange = (listener) => {
		connected = listener;
		return () => {};
	};
	const stop = connectLive(nt, data, new Recorder(writer, 'localhost'), undefined);
	const { listener } = subscriptions.get('/')!;
	const name = '/Drive/Speed';
	connected(true);
	listener.value?.(name, 'double', 1, 60_000_001);
	await Promise.resolve();
	const before = getTimeline().time!;
	connected(false);
	vi.advanceTimersByTime(10_000);
	connected(true);
	listener.value?.(name, 'double', 2, 20_001);
	await Promise.resolve();
	const time = getTimeline().time!;
	expect(time).toBe(before + 10_020_000);
	expect(data.entries.get(name)?.samples.valueAt(time)).toBe(2);
	expect(data.disconnectedTimes()).toEqual([{ start: before, end: before + 10_000_000 }]);
	stop();

	writer.close();
	const log = parseLog(new Uint8Array(await new Response(writer.readable).arrayBuffer()), () => {});
	expect(log.entries.get(name)?.samples.values()).toEqual([1, 2]);
	expect(log.entries.get(name)?.samples.timestamps[1]).toBe(70_020_001);
});

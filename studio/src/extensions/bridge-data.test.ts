import { expect, test } from 'vite-plus/test';
import type { Entry } from '@/data/data-store';
import { createSamples } from '@/data/samples';
import { historyDelta, subscriptions } from './bridge-data';

test('history sends original samples once and resets on rewrites and timeline shifts', () => {
	const samples = createSamples('number');
	const entry: Entry = { name: '/speed', kind: 'number', type: 'double', metadata: {}, samples };
	for (const value of [10, 20]) {
		samples.push(10_500_000, value);
	}
	const first = historyDelta(entry, 10_000_000)!;
	expect(first.delta).toEqual({ timestamps: [0.5, 0.5], values: [10, 20], reset: true });
	expect(historyDelta(entry, 10_000_000, first.cursor)).toBeUndefined();
	samples.push(12_000_000, 30);
	const second = historyDelta(entry, 10_000_000, first.cursor)!;
	expect(second.delta).toEqual({ timestamps: [2], values: [30], reset: false });
	samples.push(11_000_000, 25);
	const third = historyDelta(entry, 10_000_000, second.cursor)!;
	expect(third.delta).toEqual({ timestamps: [0.5, 0.5, 1, 2], values: [10, 20, 25, 30], reset: true });
	expect(historyDelta(entry, 9_000_000, third.cursor)?.delta.timestamps).toEqual([1.5, 1.5, 2, 3]);
	samples.clear();
	expect(historyDelta(entry, 10_000_000, third.cursor)?.delta).toEqual({ reset: true, values: [], timestamps: [] });
});

test('current values respect the cursor, skip unchanged data and resend after subscribing again', () => {
	const samples = createSamples('struct');
	const pose = { translation: { x: 1, y: 2 }, rotation: { value: 0 } };
	samples.push(1_000_000, pose);
	const entry: Entry = { name: '/pose', kind: 'struct', type: 'struct:Pose2d', metadata: {}, samples };
	const entries = new Map([['pose', entry]]);
	const watches = subscriptions();
	function read(time: number) {
		const frame = { values: new Map<string, unknown>(), histories: new Map() };
		watches.collect(frame, entries, time, 0);
		return frame.values;
	}
	watches.watch('pose', 'value', true);
	expect(read(999_999)).toEqual(new Map([['pose', undefined]]));
	expect(read(1_000_000).get('pose')).toEqual(pose);
	expect(read(1_500_000).size).toBe(0);
	watches.watch('pose', 'value', false);
	expect(read(0).size).toBe(0);
	watches.watch('pose', 'value', true);
	expect(read(1_500_000).get('pose')).toEqual(pose);
});

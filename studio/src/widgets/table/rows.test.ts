import { expect, test } from 'vite-plus/test';
import { createSamples } from '@/data/samples';
import { createTimeMerger } from '@/widgets/table/rows';

function samplesAt(...timestamps: number[]) {
	const samples = createSamples('number');
	for (const timestamp of timestamps) {
		samples.push(timestamp, timestamp);
	}
	return samples;
}

test('table rows are sorted and share timestamps across sources', () => {
	const merge = createTimeMerger();
	const times = merge([samplesAt(10, 30, 30, 50, 70), createSamples('number'), samplesAt(5, 30, 40)]);

	expect([...times]).toEqual([5, 10, 30, 40, 50, 70]);
});

test('live rows include lagging entries and merge repeats across updates', () => {
	const merge = createTimeMerger();
	const a = samplesAt(10, 30, 50);
	const b = samplesAt(10);
	expect([...merge([a, b])]).toEqual([10, 30, 50]);
	b.push(20, 1);
	expect([...merge([a, b])]).toEqual([10, 20, 30, 50]);
	b.push(30, 2);
	expect([...merge([a, b])]).toEqual([10, 20, 30, 50]);
	b.push(50, 4);
	a.push(50, 3);
	b.push(60, 5);
	expect([...merge([a, b])]).toEqual([10, 20, 30, 50, 60]);
});

test('rows follow rewritten history and replacement sources with the same time range', () => {
	const merge = createTimeMerger();
	const a = samplesAt(10, 30);
	merge([a]);
	a.push(20, 1);
	expect([...merge([a])]).toEqual([10, 20, 30]);
	a.trimBefore(20);
	expect([...merge([a])]).toEqual([20, 30]);
	a.clear();
	expect([...merge([a])]).toEqual([]);
	merge([samplesAt(10, 20, 30)]);
	expect([...merge([samplesAt(10, 25, 30)])]).toEqual([10, 25, 30]);
});

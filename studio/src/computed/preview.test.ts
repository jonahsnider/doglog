import { expect, test } from 'vite-plus/test';
import { previewTimes } from '@/computed/preview';
import { DataSet } from '@/data/data-set';
import { createSamples } from '@/data/samples';

function withRange(): DataSet {
	const data = new DataSet(() => {});
	data.extendTimeRange(0, 100_000_000);
	data.publish();
	return data;
}

test('preview times are spread across when the robot was enabled', () => {
	const data = withRange();
	const enabled = createSamples('boolean');
	// Enabled from 10 s to 20 s and 60 s to 70 s
	for (const [time, value] of [
		[0, false],
		[10_000_000, true],
		[20_000_000, false],
		[60_000_000, true],
		[70_000_000, false],
	] as const) {
		enabled.push(time, value);
	}
	data.addEntry('/DS:enabled', 'boolean', enabled);
	expect(previewTimes(data, false)).toEqual([12_000_000, 16_000_000, 60_000_000, 64_000_000, 68_000_000]);
});

test('preview times are spread across the whole source when the robot was never enabled, or recent live data', () => {
	const data = withRange();
	expect(previewTimes(data, false)).toEqual([10_000_000, 30_000_000, 50_000_000, 70_000_000, 90_000_000]);
	expect(previewTimes(data, true)).toEqual([73_000_000, 79_000_000, 85_000_000, 91_000_000, 97_000_000]);
});

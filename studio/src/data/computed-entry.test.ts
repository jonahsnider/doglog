import { describe, expect, test } from 'vite-plus/test';
import { ComputedEntry } from '@/data/computed-entry';
import { DataSet } from '@/data/data-set';
import { createSamples, formulaType, type Samples } from '@/data/samples';

function numbers(...items: [number, number][]): Samples {
	const samples = createSamples('number');
	for (const [timestamp, value] of items) {
		samples.push(timestamp, value);
	}
	return samples;
}

function formulas(...texts: string[]): Samples {
	const samples = createSamples('string');
	for (const [index, text] of texts.entries()) {
		samples.push(index * 1_000_000, text);
	}
	return samples;
}

function valuesOf(samples: Samples): [number, number][] {
	return samples.values().map((value, index) => [samples.timestamps[index]!, Number(value)]);
}

function computed(data: DataSet, name: string): ComputedEntry {
	const entry = data.entries.get(name);
	if (!(entry instanceof ComputedEntry)) {
		throw new TypeError(`${name} isn't a computed entry`);
	}
	return entry;
}

describe('computed entries', () => {
	test('values are calculated from inputs in their units, with the latest formula', () => {
		const data = new DataSet(() => {});
		data.addEntry('/Arm/Position', 'double', numbers([0, 1], [20_000, 1.1]), { unit: 'm' });
		data.addEntry('/Arm/Target', 'double', numbers([10_000, 0.9]), { unit: 'm' });
		data.addEntry('/Arm/Error', formulaType, formulas('`Arm/Position`', 'abs(`Arm/Position` - `Arm/Target`) - 2[in]'), {
			unit: 'in',
		});

		const error = computed(data, '/Arm/Error');
		expect(error.kind).toBe('number');
		const values = valuesOf(error.samples);
		expect(values.map(([time]) => time)).toEqual([10_000, 20_000]);
		// 0.1 m and 0.2 m are about 3.94 in and 7.87 in
		expect(values[0]![1]).toBeCloseTo(0.1 / 0.0254 - 2);
		expect(values[1]![1]).toBeCloseTo(0.2 / 0.0254 - 2);
		expect(error.metadata).toEqual({ unit: 'in' });
	});

	test('the unit is the result unit without unit metadata', () => {
		const data = new DataSet(() => {});
		data.addEntry('/Drive/Velocity', 'double', numbers([0, 1], [20_000, 2]), { unit: 'm/s' });
		data.addEntry('/Drive/Accel', formulaType, formulas('derivative(`Drive/Velocity`)'));

		const accel = computed(data, '/Drive/Accel');
		expect(accel.metadata).toEqual({ unit: 'm/s^2' });
		expect(valuesOf(accel.samples).at(-1)).toEqual([20_000, 50]);
	});

	test('a missing input is named until it arrives', () => {
		const data = new DataSet(() => {});
		data.addEntry('/Drive/Accel', formulaType, formulas('derivative(`Drive/Velocity`)'));
		const accel = computed(data, '/Drive/Accel');
		expect(accel.problem).toBe("`/Drive/Velocity` isn't in this source.");
		expect(accel.samples).toHaveLength(0);

		data.addEntry('/Drive/Velocity', 'double', numbers([0, 1], [20_000, 2]));
		expect(accel.problem).toBeUndefined();
		expect(valuesOf(accel.samples).at(-1)).toEqual([20_000, 50]);
	});

	test('cycles are errors in every entry of the cycle, and entries using them name it', () => {
		const data = new DataSet(() => {});
		data.addEntry('/A', formulaType, formulas('`B` + 1'));
		data.addEntry('/B', formulaType, formulas('`A` + 1'));
		data.addEntry('/C', formulaType, formulas('`A` * 2'));

		expect(computed(data, '/C').problem).toBe("`/A` can't be calculated.");
		expect(computed(data, '/A').problem).toBe('It depends on itself.');
		expect(computed(data, '/B').problem).toBe('It depends on itself.');
	});

	test('live samples are added as they arrive, and recalculated when inputs are shifted', () => {
		const data = new DataSet(() => {});
		const speed = data.addEntry('/Drive/Speed', 'double');
		const distance = data.addEntry('/Drive/Distance', formulaType);
		data.addSample(distance, 0, 'integral(`Drive/Speed`)');
		data.addSample(speed, 0, 2);
		data.addSample(speed, 20_000, 2);
		expect(valuesOf(distance.samples)).toEqual([
			[0, 0],
			[20_000, 0.04],
		]);

		data.addSample(speed, 40_000, 2);
		expect(valuesOf(distance.samples).at(-1)![1]).toBeCloseTo(0.08);

		data.shift(1_000_000);
		expect(valuesOf(distance.samples).map(([time]) => time)).toEqual([1_000_000, 1_020_000, 1_040_000]);
	});

	test('computed entries are calculated again from transferred and replayed data', () => {
		const data = new DataSet(() => {});
		data.addEntry('/Drive/Velocity', 'double', numbers([0, 1], [20_000, 2]), { unit: 'm/s' });
		data.addEntry('/Drive/Accel', formulaType, formulas('derivative(`Drive/Velocity`)'));
		data.publish();

		const other = new DataSet(() => {});
		other.addTransfer(data.toTransfer());
		expect(computed(other, '/Drive/Accel').metadata).toEqual({ unit: 'm/s^2' });
		expect(valuesOf(computed(other, '/Drive/Accel').samples).at(-1)).toEqual([20_000, 50]);

		const replay = data.copyForReplay();
		expect(valuesOf(computed(replay, '/Drive/Accel').samples).at(-1)).toEqual([20_000, 50]);
	});
});

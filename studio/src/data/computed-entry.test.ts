import { describe, expect, test } from 'vite-plus/test';
import { parseStructSpecification } from 'wpilog-parser';
import { ComputedEntry } from '@/data/computed-entry';
import { DataSet } from '@/data/data-set';
import type { EntryKind } from '@doglog/dashboards/data/entry-kind';
import { createSamples, formulaProperty, type Samples, type Value } from '@/data/samples';
import { readPose } from '@/widgets/field/data';

const formula = { [formulaProperty]: 1 };

function numbers(...items: [number, number][]): Samples {
	const samples = createSamples('number');
	for (const [timestamp, value] of items) {
		samples.push(timestamp, value);
	}
	return samples;
}

function samplesOf(kind: EntryKind, ...items: [number, Value][]): Samples {
	const samples = createSamples(kind);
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
		data.addEntry('/Arm/Error', 'string', formulas('`Arm/Position`', 'abs(`Arm/Position` - `Arm/Target`) - 2[in]'), {
			...formula,
			unit: 'in',
		});

		const error = computed(data, '/Arm/Error');
		expect(error.kind).toBe('number');
		const values = valuesOf(error.samples);
		expect(values.map(([time]) => time)).toEqual([10_000, 20_000]);
		// 0.1 m and 0.2 m are about 3.94 in and 7.87 in
		expect(values[0]![1]).toBeCloseTo(0.1 / 0.0254 - 2);
		expect(values[1]![1]).toBeCloseTo(0.2 / 0.0254 - 2);
		expect(error.metadata).toEqual({ ...formula, unit: 'in' });
	});

	test('the unit is the result unit without unit metadata', () => {
		const data = new DataSet(() => {});
		data.addEntry('/Drive/Velocity', 'double', numbers([0, 1], [20_000, 2]), { unit: 'm/s' });
		data.addEntry('/Drive/Accel', 'string', formulas('derivative(`Drive/Velocity`)'), formula);

		const accel = computed(data, '/Drive/Accel');
		expect(accel.metadata).toEqual({ ...formula, unit: 'm/s^2' });
		expect(valuesOf(accel.samples).at(-1)).toEqual([20_000, 50]);
	});

	test('a missing input is named until it arrives', () => {
		const data = new DataSet(() => {});
		data.addEntry('/Drive/Accel', 'string', formulas('derivative(`Drive/Velocity`)'), formula);
		const accel = computed(data, '/Drive/Accel');
		expect(accel.problem).toBe("`/Drive/Velocity` isn't in this source.");
		expect(accel.samples).toHaveLength(0);

		data.addEntry('/Drive/Velocity', 'double', numbers([0, 1], [20_000, 2]));
		expect(accel.problem).toBeUndefined();
		expect(valuesOf(accel.samples).at(-1)).toEqual([20_000, 50]);
	});

	test('cycles are errors in every entry of the cycle, and entries using them name it', () => {
		const data = new DataSet(() => {});
		data.addEntry('/A', 'string', formulas('`B` + 1'), formula);
		data.addEntry('/B', 'string', formulas('`A` + 1'), formula);
		data.addEntry('/C', 'string', formulas('`A` * 2'), formula);

		expect(computed(data, '/C').problem).toBe("`/A` can't be calculated.");
		expect(computed(data, '/A').problem).toBe('It depends on itself.');
		expect(computed(data, '/B').problem).toBe('It depends on itself.');
	});

	test('paths are found under the folders the formula entry is in, outermost first', () => {
		const data = new DataSet(() => {});
		data.addEntry('/Telemetry/Formulas/One', 'double', numbers([0, 1]));
		data.addEntry('/Formulas/Two', 'double', numbers([0, 10]));
		data.addEntry('/NT:/Telemetry/Formulas/Two', 'double', numbers([0, 20]));
		data.addEntry('/Telemetry/Formulas/Three', 'string', formulas('`Formulas/One` + `Formulas/Two`'), formula);
		data.addEntry('/NT:/Telemetry/Formulas/Three', 'string', formulas('`Formulas/One` + `Formulas/Two`'), formula);

		expect(valuesOf(computed(data, '/Telemetry/Formulas/Three').samples)).toEqual([[0, 11]]);
		// A path that is an entry is used as is
		expect(valuesOf(computed(data, '/NT:/Telemetry/Formulas/Three').samples)).toEqual([[0, 11]]);
		data.addEntry('/Telemetry/Formulas/Four', 'string', formulas('`Formulas/Missing`'), formula);
		expect(computed(data, '/Telemetry/Formulas/Four').problem).toBe("`/Formulas/Missing` isn't in this source.");
	});

	test('results that are true or false make boolean entries, from numbers and logged booleans', () => {
		const data = new DataSet(() => {});
		data.addEntry('/Arm/Error', 'double', numbers([0, 0.01], [20_000, 0.03], [40_000, 0.01]), { unit: 'm' });
		data.addEntry('/Intake/HasPiece', 'boolean', samplesOf('boolean', [0, true], [40_000, false]));
		data.addEntry('/Ready', 'string', formulas('`Arm/Error` < 1[in] && `Intake/HasPiece`'), formula);

		const ready = computed(data, '/Ready');
		expect(ready.kind).toBe('boolean');
		expect(ready.samples.values()).toEqual([true, false, false]);
		expect(ready.metadata).toEqual(formula);
	});

	test('results that are structs make struct entries widgets take, with no value while a field is missing', () => {
		const data = new DataSet(() => {});
		data.addEntry('/Drive/X', 'double', numbers([0, 1], [20_000, Number.NaN], [40_000, 2]), { unit: 'm' });
		data.addEntry('/Drive/Y', 'double', numbers([0, 12]), { unit: 'in' });
		data.addEntry('/Drive/Heading', 'double', numbers([0, 90]), { unit: 'deg' });
		data.addEntry('/Drive/Pose', 'string', formulas('Pose2d(Drive.X, Drive.Y, Drive.Heading)'), formula);

		const pose = computed(data, '/Drive/Pose');
		expect([pose.type, pose.kind, pose.problem]).toEqual(['struct:Pose2d', 'struct', undefined]);
		expect(pose.samples.timestamps.subarray(0, pose.samples.length)).toEqual(new Float64Array([0, 40_000]));
		const [first, last] = pose.samples.values().map((value) => readPose(value));
		expect(first!.x).toBe(1);
		expect(first!.y).toBeCloseTo(0.3048, 12);
		expect(first!.heading).toBeCloseTo(Math.PI / 2, 12);
		expect(last!.x).toBe(2);
		// A sample of the formula entry without metadata keeps it computed
		expect(data.addEntry('/Drive/Pose', 'string')).toBe(pose);
	});

	test('logged strings compare with text, including samples that arrive live', () => {
		const data = new DataSet(() => {});
		const state = data.addEntry('/Shooter/State', 'string');
		data.addEntry('/Shooter/ScoreTime', 'string', formulas('time(Shooter.State == "SCORE")'), formula);
		data.addSample(state, 0, 'SCORE');
		data.addSample(state, 500_000, 'SCORE');

		const scoreTime = computed(data, '/Shooter/ScoreTime');
		expect(scoreTime.metadata).toEqual({ ...formula, unit: 's' });
		expect(valuesOf(scoreTime.samples)).toEqual([
			[0, 0],
			[500_000, 0.5],
		]);

		data.addSample(state, 800_000, 'IDLE');
		data.addSample(state, 1_000_000, 'SCORE');
		expect(valuesOf(scoreTime.samples).slice(2)).toEqual([
			[800_000, 0.8],
			[1_000_000, 0],
		]);
	});

	test('fields of WPILib structs are in their units', () => {
		const data = new DataSet(() => {});
		data.addStructSchema('Pose2d', parseStructSpecification('Translation2d translation;Rotation2d rotation'));
		data.addStructSchema('Translation2d', parseStructSpecification('double x;double y'));
		data.addStructSchema('Rotation2d', parseStructSpecification('double value'));
		const pose = { translation: { x: 1, y: 2 }, rotation: { value: 0 } };
		data.addEntry('/Drive/Pose', 'struct:Pose2d', samplesOf('struct', [0, pose]));
		data.addEntry('/Drive/Error', 'string', formulas('`Drive/Pose/translation/x` - 1[in]'), formula);
		data.publish();

		const error = computed(data, '/Drive/Error');
		expect(error.metadata).toEqual({ ...formula, unit: 'm' });
		expect(valuesOf(error.samples)[0]![1]).toBeCloseTo(1 - 0.0254);
	});

	test('live samples are added as they arrive, and recalculated when inputs are shifted', () => {
		const data = new DataSet(() => {});
		const speed = data.addEntry('/Drive/Speed', 'double');
		const distance = data.addEntry('/Drive/Distance', 'string', undefined, formula);
		// Values are added without metadata, they don't turn it back into a string entry
		expect(data.addEntry('/Drive/Distance', 'string')).toBe(distance);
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
		data.addEntry('/Drive/Accel', 'string', formulas('derivative(`Drive/Velocity`)'), formula);
		data.publish();

		const other = new DataSet(() => {});
		other.addTransfer(data.toTransfer());
		expect(computed(other, '/Drive/Accel').metadata).toEqual({ ...formula, unit: 'm/s^2' });
		expect(valuesOf(computed(other, '/Drive/Accel').samples).at(-1)).toEqual([20_000, 50]);

		const replay = data.copyForReplay();
		expect(valuesOf(computed(replay, '/Drive/Accel').samples).at(-1)).toEqual([20_000, 50]);
	});
});

describe('computed entries a dashboard defines', () => {
	test('are calculated in each source until removed, and logged entries with the same name win', () => {
		const data = new DataSet(() => {});
		data.addEntry('/Arm/Position', 'double', numbers([0, 1], [10_000, 2]), { unit: 'm' });
		data.setDefinedFormulas(new Map([['/Arm/Inches', { formula: 'Arm.Position', unit: 'in' }]]));
		expect(valuesOf(computed(data, '/Arm/Inches').samples)).toEqual([
			[0, 1 / 0.0254],
			[10_000, 2 / 0.0254],
		]);
		expect(computed(data, '/Arm/Inches').defined).toBe(true);

		data.setDefinedFormulas(new Map([['/Arm/Inches', { formula: 'Arm.Position * 2' }]]));
		expect(valuesOf(computed(data, '/Arm/Inches').samples).at(-1)).toEqual([10_000, 4]);

		// The replay keeps them, other windows add their own
		data.publish();
		expect(computed(data.copyForReplay(), '/Arm/Inches').defined).toBe(true);
		expect(data.toTransfer().entries.map(({ name }) => name)).toEqual(['/Arm/Position']);

		data.addEntry('/Arm/Inches', 'double', numbers([0, 5]));
		data.setDefinedFormulas(new Map([['/Arm/Inches', { formula: 'Arm.Position' }]]));
		expect(data.entries.get('/Arm/Inches')).not.toBeInstanceOf(ComputedEntry);

		data.setDefinedFormulas(new Map([['/Arm/Double', { formula: 'Arm.Position * 2' }]]));
		data.setDefinedFormulas(new Map());
		expect(data.entries.has('/Arm/Double')).toBe(false);
		expect(data.entries.has('/Arm/Inches')).toBe(true);
	});
});

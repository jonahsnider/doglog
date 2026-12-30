import { expect, test } from 'vite-plus/test';
import { check, createEvaluator, defineFunction, parse, type Series } from '../src/index.ts';

function series(samples: [number, number | string][]): Series {
	return {
		timestamps: samples.map(([time]) => time),
		values: samples.map(([, value]) => value),
		length: samples.length,
	};
}

function plan(text: string, options?: Parameters<typeof check>[1]) {
	const { formula } = parse(text);
	return check(formula!, options);
}

function output(evaluator: ReturnType<typeof createEvaluator>): [number, number][] {
	const { timestamps, values, length } = evaluator.output;
	return Array.from({ length }, (_, index) => [timestamps[index]!, values[index]!]);
}

const velocity: [number, number][] = [
	[0, 0],
	[20_000, 1],
	[40_000, 3],
	[60_000, 2],
];

test('syncing samples as they arrive gives the same output as syncing them at once', () => {
	const formula = plan('integral(derivative(`Drive/Velocity`)) + `Drive/Velocity`', {
		units: () => 'm/s',
	});
	const whole = createEvaluator(formula);
	whole.sync({ '/Drive/Velocity': series(velocity) });

	const live = createEvaluator(formula);
	for (let count = 1; count <= velocity.length; count++) {
		expect(live.sync({ '/Drive/Velocity': series(velocity.slice(0, count)) })).toEqual({ restarted: false });
	}
	expect(output(live)).toEqual(output(whole));
});

test('a sample older than the latest output starts over', () => {
	const formula = plan('`A` - `B`');
	const evaluator = createEvaluator(formula);
	evaluator.sync({ '/A': series([[0, 10]]), '/B': series([[10, 1]]) });
	expect(output(evaluator)).toEqual([[10, 9]]);

	// `/A` gets a sample at 5, before the output at 10
	const result = evaluator.sync({
		'/A': series([
			[0, 10],
			[5, 20],
		]),
		'/B': series([[10, 1]]),
	});
	expect(result).toEqual({ restarted: true });
	expect(output(evaluator)).toEqual([[10, 19]]);
});

test('string entries compare with each other and with strings in the formula', () => {
	const types = () => 'string' as const;
	const evaluator = createEvaluator(plan('Shooter.State == Shooter.Goal && Shooter.Goal != "IDLE"', { types }));
	evaluator.sync({
		'/Shooter/State': series([
			[0, 'IDLE'],
			[1, 'SCORE'],
			[2, 'AIM'],
		]),
		'/Shooter/Goal': series([
			[0, 'IDLE'],
			[1, 'SCORE'],
		]),
	});
	expect(output(evaluator)).toEqual([
		[0, 0],
		[1, 1],
		[2, 0],
	]);
});

test('custom functions get values in base units', () => {
	const turned = defineFunction({
		name: 'turned',
		arguments: 1,
		create: () => {
			let previous: number | undefined;
			let total = 0;
			return {
				step: (_time, [angle]) => {
					total += previous === undefined ? 0 : Math.abs(angle! - previous);
					previous = angle;
					return total;
				},
			};
		},
	});
	const formula = plan('turned(`Gyro/Yaw`[deg])', { functions: [turned], unit: 'rad' });
	const evaluator = createEvaluator(formula);
	evaluator.sync({
		'/Gyro/Yaw': series([
			[0, 0],
			[1, 90],
			[2, 0],
		]),
	});
	expect(output(evaluator)[2]![1]).toBeCloseTo(Math.PI, 12);
});

test('a struct result has its fields in base units, in a row for each sample', () => {
	const formula = plan('Pose2d(Drive.X[ft], Drive.Y, Drive.Heading[deg])', { units: () => 'm' });
	expect(formula.type).toBe('struct');
	expect(formula.struct?.fields.map((path) => path.join('.'))).toEqual([
		'translation.x',
		'translation.y',
		'rotation.value',
	]);
	const evaluator = createEvaluator(formula);
	evaluator.sync({
		'/Drive/X': series([
			[0, 3],
			[30, 6],
		]),
		'/Drive/Y': series([[10, 2]]),
		'/Drive/Heading': series([[20, 90]]),
	});
	const { timestamps, values, length } = evaluator.output;
	expect(Array.from(timestamps.subarray(0, length))).toEqual([20, 30]);
	const rows = [Array.from(values.subarray(0, 3)), Array.from(values.subarray(3, 6))];
	for (const [row, x] of [0.9144, 1.8288].entries()) {
		expect(rows[row]![0]).toBeCloseTo(x, 12);
		expect(rows[row]![1]).toBe(2);
		expect(rows[row]![2]).toBeCloseTo(Math.PI / 2, 12);
	}
});

test('3D rotations are quaternions from roll, then pitch, then yaw around the fixed axes', () => {
	const formula = plan('Pose3d(1, 2, Arm.Z, 90[deg], 0, Arm.Yaw[deg])', { units: () => 'm' });
	expect(formula.struct?.fields.map((path) => path.join('.'))).toEqual([
		'translation.x',
		'translation.y',
		'translation.z',
		'rotation.q.w',
		'rotation.q.x',
		'rotation.q.y',
		'rotation.q.z',
	]);
	const evaluator = createEvaluator(formula);
	evaluator.sync({
		'/Arm/Z': series([[0, 3]]),
		'/Arm/Yaw': series([
			[0, 0],
			[1, 90],
		]),
	});
	const rows = [
		Array.from(evaluator.output.values.subarray(0, 7)),
		Array.from(evaluator.output.values.subarray(7, 14)),
	];
	expect(rows[0]!.slice(0, 3)).toEqual([1, 2, 3]);
	const half = Math.SQRT1_2;
	// Rolling 90° is (cos 45°, sin 45°, 0, 0). Then yawing 90° around the fixed Z axis is q(yaw) * q(roll), which would
	// have a negative y the other way around.
	const expected = [
		[half, half, 0, 0],
		[0.5, 0.5, 0.5, 0.5],
	];
	for (const [row, quaternion] of expected.entries()) {
		for (const [index, value] of quaternion.entries()) {
			expect(rows[row]![3 + index]).toBeCloseTo(value, 12);
		}
	}
});

test('numbers without a unit and entries whose unit is unknown are in the field unit', () => {
	const evaluator = createEvaluator(plan('Translation2d(Drive.X, 1)'));
	evaluator.sync({ '/Drive/X': series([[0, 5]]) });
	expect(Array.from(evaluator.output.values.subarray(0, 2))).toEqual([5, 1]);
});

test.each([
	['Pose2d(Drive.X, Drive.Y, Drive.Heading[deg]) + 1', {}, 'can only be the result'],
	['Pose2d(Drive.X[m], Drive.Y[m], Drive.Heading)', {}, 'angle with a known unit'],
	['Pose2d(Drive.X[m], Drive.Y[s], Drive.Heading[deg])', {}, 'Argument 2 of Pose2d() needs length, not time.'],
	['Translation2d(1, 2)', {}, 'needs at least one entry'],
	['Rotation2d(Gyro.Yaw[deg])', { unit: 'deg' }, "The result is a Rotation2d, it can't be in deg."],
])('%s is an error', (text, options, message) => {
	expect(plan(text, options).errors[0]?.message).toContain(message);
});

test('true and false are boolean constants', () => {
	const types = () => 'boolean' as const;
	const evaluator = createEvaluator(plan('Intake.HasPiece ? Arm.Ready : true', { types }));
	evaluator.sync({
		'/Intake/HasPiece': series([
			[0, 1],
			[1, 0],
		]),
		'/Arm/Ready': series([[0, 0]]),
	});
	expect(output(evaluator)).toEqual([
		[0, 0],
		[1, 1],
	]);
	expect(plan('Intake.HasPiece != false', { types }).type).toBe('boolean');
	expect(plan('Arm.Position + true').errors).toEqual([expect.objectContaining({ code: 'type' })]);
});

test('round distinguishes decimal ties from nearby values', () => {
	const evaluator = createEvaluator(plan('round(Drive.X, 2)'));
	evaluator.sync({
		'/Drive/X': series([
			[0, 1.004999999],
			[1, 1.005],
			[2, -1.005],
			[3, -1.005000001],
			[4, 0.024999999999999998],
			[5, 0.025],
			[6, 0.025000000000000005],
			[7, -0.024999999999999998],
		]),
	});
	expect(output(evaluator)).toEqual([
		[0, 1],
		[1, 1.01],
		[2, -1.01],
		[3, -1.01],
		[4, 0.02],
		[5, 0.03],
		[6, 0.03],
		[7, -0.02],
	]);
});

test.each(['-1', '1.5', '2[m]', 'Drive.Y', '1 / 0'])('round rejects %s as the number of decimal places', (decimals) => {
	expect(plan(`round(Drive.X, ${decimals})`).errors).toHaveLength(1);
});

test('rounding preserves integers too large to represent half steps', () => {
	const evaluator = createEvaluator(plan('round(Drive.X)'));
	evaluator.sync({ '/Drive/X': series([[0, 2 ** 52]]) });
	expect(output(evaluator)).toEqual([[0, 2 ** 52]]);
});

test('rounding a ratio uses its unitless value', () => {
	const formula = plan('round(Drive.X[cm] / 1[m])');
	expect(formula.unit?.label).toBe('');
	const evaluator = createEvaluator(formula);
	evaluator.sync({ '/Drive/X': series([[0, 150]]) });
	expect(output(evaluator)).toEqual([[0, 2]]);
});

test('round keeps decimal places when scaling loses the fractional part', () => {
	const evaluator = createEvaluator(plan('round(Drive.X, 1)'));
	evaluator.sync({ '/Drive/X': series([[0, 450359962737050.06]]) });
	expect(output(evaluator)).toEqual([[0, 450359962737050.1]]);
});

test.each(['ceil(Drive.X)', 'round(Drive.X)', 'round(Drive.X, 1)'])(
	'%s preserves negative zero for atan2',
	(expression) => {
		const evaluator = createEvaluator(plan(`atan2(${expression}, -1)`));
		evaluator.sync({ '/Drive/X': series([[0, -0.01]]) });
		expect(output(evaluator)).toEqual([[0, -Math.PI]]);
	},
);

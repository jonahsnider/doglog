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

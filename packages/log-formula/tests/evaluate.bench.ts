import { test } from 'vite-plus/test';
import { check, createEvaluator, parse, type Series } from '../src/index.ts';

const count = 1_000_000;
// A robot loop at 50 Hz
const period = 20_000;

function samples(value: (index: number) => number): Series {
	const timestamps = new Float64Array(count);
	const values = new Float64Array(count);
	for (let index = 0; index < count; index++) {
		timestamps[index] = index * period;
		values[index] = value(index);
	}
	return { timestamps, values, length: count };
}

const inputs = {
	'/Main/RobotHeading': samples((index) => ((index * 3) % 360) - 180),
	'/Main/AngularVelocity': samples((index) => Math.sin(index / 50) * 150),
};
const { formula } = parse(
	'gyro = integral(abs(derivative(unwrap(`Main/RobotHeading`[deg]))))\nwheels = integral(abs(`Main/AngularVelocity`[deg/s]))\ngyro / wheels',
);
const plan = check(formula!);

// Shows whether formulas need to move to a worker or be compiled, see `docs/evaluation.md`
test('turn tracking over 1M samples of two entries', { timeout: 10 * 60_000 }, async ({ bench }) => {
	const options = { iterations: 5, time: 0, warmupIterations: 1, warmupTime: 0 };
	await bench('at once', () => {
		createEvaluator(plan).sync(inputs);
	}).run(options);

	await bench('live, 10 samples per sync', () => {
		const evaluator = createEvaluator(plan);
		for (let length = 10; length <= count; length += 10) {
			evaluator.sync({
				'/Main/RobotHeading': { ...inputs['/Main/RobotHeading'], length },
				'/Main/AngularVelocity': { ...inputs['/Main/AngularVelocity'], length },
			});
		}
	}).run(options);
});

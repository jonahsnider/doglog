import { expect, test } from 'vite-plus/test';
import {
	StructSamples,
	type StructSchema,
	maxLiveSamples,
	createSamples,
	type Samples,
	trimOldest,
} from '@/data/samples';

/** Live history at its limit, spread across entries like a robot's topics */
function fullHistory(): Samples[] {
	const entryCount = 1000;
	const length = maxLiveSamples / entryCount;
	return Array.from({ length: entryCount }, () => {
		const samples = createSamples('number');
		for (let i = 0; i < length; i++) {
			samples.push(i * 20_000, Math.random());
		}
		return samples;
	});
}

// Performance spec: live values appear within about 100 ms, and the UI stays responsive while receiving live data.
// Trimming numeric history moves the retained samples on the main thread.
// The timeout is for CodSpeed, which runs benchmarks under Valgrind
test('trimming live history at its limit', { timeout: 10 * 60_000 }, async ({ bench }) => {
	let history: Samples[] = [];

	const result = await bench(
		'trim 10% of live history',
		{
			beforeEach() {
				history = fullHistory();
			},
		},
		() => {
			// Matches `trimHistory` in the data store
			trimOldest(history, maxLiveSamples * 0.1);
		},
	).run({ iterations: 10, time: 0, warmupIterations: 2, warmupTime: 0 });

	// CodSpeed doesn't report times, so this only checks local runs
	expect(result.latency.max, 'a task longer than 50 ms makes the page feel unresponsive').toBeLessThan(50);
});

test.for([
	{ name: 'Translation3d', stride: 24 },
	{ name: 'Pose3d', stride: 56 },
])('live $name arrays', async ({ name, stride }, { bench }) => {
	const schema: StructSchema = {
		name,
		array: true,
		stride,
		schemas: [
			['Translation3d', 'double x;double y;double z'],
			['Quaternion', 'double w;double x;double y;double z'],
			['Rotation3d', 'Quaternion q'],
			['Pose3d', 'Translation3d translation;Rotation3d rotation'],
		],
	};
	const bytes = new Uint8Array(500 * schema.stride);
	const options = { iterations: 5, time: 0, warmupIterations: 1, warmupTime: 0 };
	const history = () => {
		const samples = new StructSamples();
		for (let i = 0; i < 250; i++) {
			samples.pushBytes(i * 20_000, bytes, schema);
		}
		return samples;
	};
	await bench('store five seconds of live history', () => {
		history();
	}).run(options);
	const samples = history();
	expect(samples.lengthAt(249)).toBe(500);
	await bench('read adjacent frames for interpolation', () => {
		for (let i = 1; i < samples.length; i++) {
			samples.value(i - 1);
			samples.value(i);
		}
	}).run(options);
	await bench('read one game piece across history', () => {
		for (let i = 0; i < samples.length; i++) {
			samples.itemAt(i, 42);
		}
	}).run(options);
});

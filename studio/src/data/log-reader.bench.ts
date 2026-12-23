import { syntheticRevlog } from '@/data/synthetic-revlog';
import { VendorLogReader } from '@/data/vendor-log-reader';
import { logIndexer } from '@/data/parse-log';
import { expect, test, type TestContext } from 'vite-plus/test';
import { LogReader } from '@/data/log-reader';
import { syntheticLog } from '@/data/synthetic-log';

// CodSpeed counts instructions under Valgrind instead of timing, which is far slower, and a smaller log catches the same regressions
const size = (import.meta.env['CODSPEED_ENV'] === undefined ? 100 : 10) * 1024 * 1024;

const bound = (name: string) => name === '/Robot/SystemStats/BatteryVoltage' || name.startsWith('/DriverStation/');

const options = { iterations: 5, time: 0, warmupIterations: 1, warmupTime: 0 };
const batches = import.meta.env['CODSPEED_ENV'] === undefined ? 100_000 : 10_000;

// The timeout is for CodSpeed, which runs benchmarks under Valgrind
test('reading a log in phases', { timeout: 10 * 60_000 }, async ({ bench }) => {
	const bytes = syntheticLog(size);

	const readBound = () => {
		const indexer = logIndexer(bound);
		indexer.scan(bytes);
		const reader = new LogReader(indexer);
		reader.read(bound);
		return reader;
	};
	await bench('read a bound graph before the rest of the log', () => {
		readBound();
	}).run(options);
	await bench('read a bound graph and finish the entire log', () => {
		readBound().finish();
	}).run(options);
	let reader: LogReader | undefined;
	await bench('index a log', () => {
		reader = new LogReader(bytes);
	}).run(options);

	await bench(
		'decode every entry of an indexed log',
		{
			beforeEach() {
				reader = new LogReader(bytes);
			},
		},
		() => {
			reader!.finish();
		},
	).run(options);

	await benchmarkRevlog(bench);
});

async function benchmarkRevlog(bench: TestContext['bench']) {
	const bytes = syntheticRevlog(batches);
	const signal = '/REV/CAN_0/Spark-3/APPLIED_OUTPUT';
	const include = (name: string) => name === signal;
	const readBound = () => {
		const reader = new VendorLogReader(bytes, () => {});
		reader.read(include);
		return reader;
	};

	const reader = readBound();
	expect(reader.entries.size).toBe(1);
	expect(reader.entries.get(signal)?.samples.length).toBe(batches);
	const log = reader.finish();
	expect(log.unreadBytes).toBe(0);
	expect(log.entries.get('/REV/CAN_0/Spark-8/VOLTAGE')?.samples.length).toBe(batches);

	await bench('read a bound graph before the rest of the REVLOG', () => {
		readBound();
	}).run(options);
	await bench('read a bound graph and finish the entire REVLOG', () => {
		readBound().finish();
	}).run(options);
}

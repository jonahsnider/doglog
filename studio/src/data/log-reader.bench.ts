import { logIndexer } from '@/data/parse-log';
import { test } from 'vite-plus/test';
import { LogReader } from '@/data/log-reader';
import { syntheticLog } from '@/data/synthetic-log';

// CodSpeed counts instructions under Valgrind instead of timing, which is far slower, and a smaller log catches the same regressions
const size = (import.meta.env['CODSPEED_ENV'] === undefined ? 100 : 10) * 1024 * 1024;

const bound = (name: string) => name === '/Robot/SystemStats/BatteryVoltage' || name.startsWith('/DriverStation/');

// The timeout is for CodSpeed, which runs benchmarks under Valgrind
test('reading a log in phases', { timeout: 10 * 60_000 }, async ({ bench }) => {
	const bytes = syntheticLog(size);
	const options = { iterations: 5, time: 0, warmupIterations: 1, warmupTime: 0 };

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
});

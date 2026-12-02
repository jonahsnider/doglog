import { test } from 'vite-plus/test';
import { LogReader } from '@/data/log-reader';
import { syntheticLog } from '@/data/synthetic-log';

// CodSpeed counts instructions under Valgrind instead of timing, which is far slower, and a smaller log catches the same regressions
const size = (import.meta.env['CODSPEED_ENV'] === undefined ? 100 : 10) * 1024 * 1024;

// The two phases of `parse-log.bench.ts`, timed apart: indexing must finish before any entry is shown, and decoding
// runs after the entries dashboards use are sent
// The timeout is for CodSpeed, which runs benchmarks under Valgrind
test('reading a log in phases', { timeout: 10 * 60_000 }, async ({ bench }) => {
	const bytes = syntheticLog(size);
	const options = { iterations: 5, time: 0, warmupIterations: 1, warmupTime: 0 };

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

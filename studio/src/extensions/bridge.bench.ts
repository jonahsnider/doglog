import { test } from 'vite-plus/test';
import { DataSet } from '@/data/data-set';
import { buildCatalog } from './bridge';

test('five widgets opening the same 10,000-entry log', async ({ bench }) => {
	const data = new DataSet(() => {});
	for (let i = 0; i < 10000; i++) {
		data.addEntry(`/Robot/Motor/Velocity/${i}`, 'double');
	}
	const source = { data, map: data.entries };
	await bench('prepare catalogs on a source change', () => {
		const visible = [source];
		for (let i = 0; i < 5; i++) {
			buildCatalog(visible);
		}
	}).run({ iterations: 30, time: 0, warmupIterations: 5, warmupTime: 0 });
});

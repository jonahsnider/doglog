import { expect, test } from 'vite-plus/test';
import { DataSet } from '@/data/data-set';
import { sourcesStore, sourceState } from '@/data/source-store';
import { buildCatalog } from './bridge';
import { timeline } from './bridge-data';

test('a catalog follows both the entry snapshot and the identity of its source', ({ onTestFinished }) => {
	const data = new DataSet(() => {});
	const saved = sourcesStore.get();
	onTestFinished(() => {
		sourceState.logData.delete('catalog-test');
		sourcesStore.set(saved);
	});
	const log = { type: 'log', fileName: 'old.wpilog', id: 'catalog-test', status: 'loaded' } as const;
	sourceState.logData.set(log.id, data);
	sourcesStore.set({ logs: [log] });
	data.addEntry('/a', 'double');
	const visible = [{ data, map: new Map(data.entries) }];
	const first = buildCatalog(visible);
	expect(buildCatalog(visible)).toBe(first);
	data.setStartTime(3_000_000);
	expect(timeline(1_000_000, visible, first.catalog).sourceStarts?.[log.id]).toBe(2);
	data.shift(500_000);
	expect(timeline(1_000_000, visible, first.catalog).sourceStarts?.[log.id]).toBe(2.5);
	sourcesStore.set({ logs: [{ ...log, fileName: 'new.wpilog' }] });
	const renamed = buildCatalog(visible);
	expect(renamed.catalog.sources[0]?.name).toBe('new.wpilog');
	expect(first.catalog.sources[0]?.name).toBe('old.wpilog');
	data.addEntry('/b', 'string');
	const next = buildCatalog([{ data, map: data.entries }]);
	expect(next.catalog.entries.map((e) => e.name)).toEqual(['/a', '/b']);
	expect(first.catalog.entries).toHaveLength(1);
});

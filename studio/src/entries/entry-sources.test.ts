import { expect, test } from 'vite-plus/test';
import { DataSet } from '@/data/data-set';
import { getVisibleEntries, setVisibleData } from '@/data/data-store';
import { type LogSource, sourceState } from '@/data/source-store';
import { entrySource, partialSources } from './entry-sources';

test('entries are marked with the sources that have them only when another visible source lacks them', ({
	onTestFinished,
}) => {
	const logs = ['a.wpilog', 'b.wpilog', 'c.wpilog'].map((fileName): LogSource => {
		return { type: 'log', id: fileName, fileName, status: 'loaded' };
	});
	const names = [['/Arm'], ['/Arm', '/Vision'], ['/Arm', '/Vision', '/Extra']];
	const data = names.map((entries, index) => {
		const set = new DataSet(() => {});
		for (const name of entries) {
			set.addSample(set.addEntry(name, 'double'), 0, 1);
		}
		set.publish();
		sourceState.logData.set(logs[index]!.id, set);
		return set;
	});
	onTestFinished(() => {
		setVisibleData([]);
		sourceState.logData.clear();
	});
	setVisibleData(data);
	expect(entrySource(data[1]!.entries.get('/Vision')!, { logs })).toBe(logs[1]);
	expect(entrySource(data[2]!.entries.get('/Extra')!, { logs })).toBe(logs[2]);
	expect(Object.fromEntries(partialSources(getVisibleEntries(), { logs }))).toEqual({
		'/Vision': ['b', 'c'],
		'/Extra': ['c'],
	});
	setVisibleData(data.slice(1, 2));
	expect(partialSources(getVisibleEntries(), { logs: logs.slice(1, 2) }).size).toBe(0);
});

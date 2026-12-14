import { expect, test } from 'vite-plus/test';
import { robotRuns } from './robot-runs';

const log = (name: string, volume: string) => ({
	name,
	volume,
	size: 42,
	modified: Date.UTC(2025, 0, 1),
	recent: false,
	revision: volume,
});

test('keeps split match logs together across volumes and separates seasons', () => {
	const start = log('WPILIB_20261212_194500_CAPH_Q40.wpilog', 'Internal');
	const part = log('WPILIB_20261212_194500_CAPH_Q40.2.wpilog', 'USB');
	const previous = log('WPILIB_20241212_194500_CAPH_Q40.wpilog', 'Internal');
	const renamed = log('Drive tuning.wpilog', 'USB');
	const { runs, name, file } = robotRuns([previous, part, renamed, start]);
	expect(runs.map((run) => run.logs.map(file))).toEqual([[start, part], [renamed], [previous]]);
	expect(name(runs[1]!)).toBe(renamed.name);
	expect(runs[1]!.start).toBe(renamed.modified);
});

test('keeps identically named test runs independently selectable on each drive', () => {
	const files = ['Internal', 'USB'].map((volume) => log('test.wpilog', volume));
	const { runs, file } = robotRuns(files);
	expect(new Set(runs.map((run) => run.folder)).size).toBe(2);
	expect(runs.flatMap((run) => run.logs.map(file))).toEqual(expect.arrayContaining(files));
});

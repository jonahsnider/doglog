import { expect, test } from 'vite-plus/test';
import type { Run, RunLog } from '@/sync/runs';
import { otherRunLogs } from './runs';
import { fileRun } from './file-run';

const file = (path: string, size = 10) => ({ path, size, version: '1' });
const run = (folder: string, match: string, logs: RunLog[]): Run => ({
	folder,
	start: 1,
	match,
	kind: 'qualification',
	event: 'CAPH',
	logs,
	videos: [],
	duration: 150,
});
const stored = (path: string): RunLog => ({ name: path.split('/').at(-1)!, size: 10, stored: path });
const localRuns = (size: number) => [run('', 'Q1', [{ name: 'robot.wpilog', size, path: '/sync/robot.wpilog' }])];
const none = { runs: [], localRuns: [], sources: [] };

test('a log opens from its own path with its run’s details when another folder has the same name', () => {
	const files = [file('CAPH/Q1/robot.wpilog'), file('CAPH/Q2/robot.wpilog')];
	const q1 = run('CAPH/Q1', 'CAPH Q1', [stored('CAPH/Q1/robot.wpilog')]);
	const q2 = run('CAPH/Q2', 'CAPH Q2', [stored('CAPH/Q2/robot.wpilog'), stored('CAPH/Q2/rio.hoot')]);
	const saved = run('', 'CAPH Q1', [{ name: 'robot.wpilog', size: 10, path: '/sync/robot.wpilog' }]);
	const opened = files.map((each) => fileRun(each, { files, runs: [q1, q2], localRuns: [saved], sources: [] }));

	expect(opened.map(({ log }) => log)).toEqual([
		{ name: 'CAPH/Q1/robot.wpilog', size: 10, stored: 'CAPH/Q1/robot.wpilog' },
		{ name: 'CAPH/Q2/robot.wpilog', size: 10, stored: 'CAPH/Q2/robot.wpilog' },
	]);
	expect(opened[1]!.run).toEqual({ ...q2, logs: [opened[1]!.log, q2.logs[1]] });
});

test('a log doesn’t reuse an open source with its name from somewhere else', () => {
	const files = [file('robot.wpilog')];
	const open = (logs: RunLog[]) =>
		fileRun(files[0]!, { ...none, files, sources: [{ fileName: 'robot.wpilog', run: run('', 'Q1', logs) }] }).log.name;
	expect(open([stored('robot.wpilog')])).toBe('robot.wpilog');
	expect(open([stored('other/robot.wpilog')])).toBe('/robot.wpilog');
	expect(fileRun(files[0]!, { ...none, files, sources: [{ fileName: 'robot.wpilog' }] }).log.name).toBe(
		'/robot.wpilog',
	);
});

test('a log on this computer opens without downloading only when it’s the same size', () => {
	const files = [file('CAPH/Q1/robot.wpilog')];
	expect(fileRun(files[0]!, { ...none, files, localRuns: localRuns(10) }).log.path).toBe('/sync/robot.wpilog');
	expect(fileRun(files[0]!, { ...none, files, localRuns: localRuns(9) }).log.path).toBeUndefined();
});

test('logs Cloud doesn’t have open with what their names say', () => {
	const match = file('Misc/FRC_20270313_161204_CAPH_Q12.wpilog');
	const unknown = file('Misc/test.wpilog');
	const files = [match, unknown];
	expect(fileRun(match, { ...none, files }).run).toMatchObject({ folder: 'Misc', match: 'CAPH Q12', event: 'CAPH' });
	expect(fileRun(unknown, { ...none, files })).toEqual({
		run: {
			folder: 'Misc',
			start: 0,
			match: undefined,
			kind: 'other',
			event: undefined,
			logs: [{ name: 'test.wpilog', size: 10, stored: 'Misc/test.wpilog' }],
			videos: [],
		},
		log: { name: 'test.wpilog', size: 10, stored: 'Misc/test.wpilog' },
	});
});

test('a run arriving after a file opens offers only its remaining logs', () => {
	const file1 = file('Q1/robot.wpilog');
	const file2 = file('Q2/robot.wpilog');
	const files = [file1, file2];
	const opened = fileRun(file1, { ...none, files });
	const sibling = stored('Q1/rio.hoot');
	const cloud = run('Q1', 'Q1', [stored(file1.path), sibling]);
	const sources = [{ id: 'source', fileName: opened.log.name, run: opened.run }];
	expect(otherRunLogs(sources, [run('Q2', 'Q2', [stored(file2.path)]), cloud]).get('source')).toEqual({
		run: cloud,
		logs: [sibling],
	});
	expect(fileRun(file1, { ...none, files: [file1], sources }).log.name).toBe(opened.log.name);
});

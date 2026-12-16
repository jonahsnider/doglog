import { expect, test } from 'vite-plus/test';
import { robotDownloads } from './ios-downloads';

test('resume a split log in its existing folder and put new parts in the match folder', () => {
	const name = 'WPILIB_20270315_143000_CAPH_Q12.wpilog';
	const part = name.replace('.wpilog', '.2.wpilog');
	const remote = [name, part, 'FRC_TBD_b4bc.wpilog'].map((file) => ({
		name: file,
		path: `/U/logs/${file}`,
		size: 123,
	}));
	const plan = robotDownloads.plan(remote, [{ name, dir: 'custom', size: 64 }], 99999, true, 0, null);
	expect(plan.logs.map(({ dir, name: file, offset }) => ({ dir, name: file, offset }))).toEqual([
		{ dir: '2027/CAPH/Q12', name: part, offset: 0 },
		{ dir: 'custom', name, offset: 64 },
	]);
});

test('storage limits keep a local log until the uploaded size matches', () => {
	const name = 'FRC_20260318_090000.wpilog';
	const local = [{ name, dir: 'run', size: 100 }];
	expect(robotDownloads.plan([], local, 14, false, 50, { [name]: 80 }).deletions).toEqual([]);
	expect(robotDownloads.plan([], local, 14, false, 50, { [name]: 100 }).deletions).toEqual(local);
});

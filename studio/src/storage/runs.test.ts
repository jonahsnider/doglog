import { expect, test } from 'vite-plus/test';
import { groupRuns } from '@/sync/runs';
import type { Id } from '../../../cloud/convex/_generated/dataModel';
import type { CloudRuns, ListedFile, ListedRun } from './cloud-runs.ts';
import { cloudRuns, isUploaded, mergeRuns, missingFiles, runForLog, recentRunLogs } from './runs.ts';

const q18 = 'WPILIB_20270313_231204_CAPH_Q18.wpilog';
const q18Hoot = 'CAPH_Q18_rio_2027-03-13_23-12-04.hoot';
const q19 = 'WPILIB_20270313_233000_CAPH_Q19.wpilog';

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Cloud's IDs are strings, these stand in for them
const runId = (id: string) => id as Id<'runs'>;
const run = (id: string, details: Partial<ListedRun> = {}): ListedRun => ({ id: runId(id), ...details });
const file = (id: string, inRun: string | undefined, fields: Omit<ListedFile, 'id' | 'runId'>): ListedFile => ({
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Cloud's IDs are strings, these stand in for them
	id: id as Id<'runFiles'>,
	...(inRun === undefined ? {} : { runId: runId(inRun) }),
	...fields,
});
const cloud = (runs: ListedRun[], files: ListedFile[]): CloudRuns => ({ teamId: 'team', runs, files });
const listing = (paths: string[]) => ({ files: paths.map((path) => ({ path, size: 1, version: '1' })), at: 0 });

test("reads runs, their logs, and their cameras' clips from Cloud", () => {
	const runs = cloudRuns(
		cloud(
			[run('q18', { duration: 154.2, start: '2027-03-13T16:12:04-07:00', event: 'CAPH', match: 'Q18' })],
			[
				file('hoot', 'q18', { kind: 'log', path: `2027/CAPH/Q18/${q18Hoot}`, size: 50 }),
				file('log', 'q18', { kind: 'log', path: `2027/CAPH/Q18/${q18}`, size: 100 }),
				file('teleop', 'q18', { kind: 'video', path: '2027/CAPH/Q18/teleop.mp4', camera: 'Stands', offset: -21.8 }),
				file('auto', 'q18', { kind: 'video', path: '2027/CAPH/Q18/auto.mp4', camera: 'Stands', offset: -3.42 }),
				file('yt', 'q18', { kind: 'video', camera: 'Broadcast', offset: 12.5, youtube: 'https://youtu.be/abc' }),
			],
		),
		listing(['2027/CAPH/Q18/auto.mp4.jpg']),
	);

	expect(runs).toHaveLength(1);
	const [match] = runs;
	expect(match).toMatchObject({
		id: 'q18',
		folder: '2027/CAPH/Q18',
		match: 'CAPH Q18',
		kind: 'qualification',
		event: 'CAPH',
		duration: 154.2,
		start: Date.parse('2027-03-13T23:12:04Z'),
	});
	// Robot logs come before HOOT logs
	expect(match!.logs.map((log) => log.name)).toEqual([q18, q18Hoot]);
	// Cameras in order, then a camera's clips by when they start, so the poster is from the earliest
	expect(match!.videos.map((video) => [video.camera, video.file, video.poster])).toEqual([
		['Broadcast', undefined, undefined],
		['Stands', '2027/CAPH/Q18/auto.mp4', '2027/CAPH/Q18/auto.mp4.jpg'],
		['Stands', '2027/CAPH/Q18/teleop.mp4', undefined],
	]);
});

test("a run without details starts when its log's name says, and shows its missing files", () => {
	const [practice] = cloudRuns(
		cloud(
			[run('p')],
			[
				file('log', 'p', { kind: 'log', path: `2026/alpha-robot/2026-11-12/12-38-15/${q19}`, size: 80 }),
				file('video', 'p', { kind: 'video', path: '2026/alpha-robot/2026-11-12/12-38-15/pit.mov', missing: true }),
			],
		),
		undefined,
	);
	expect(practice).toMatchObject({ start: Date.parse('2027-03-13T23:30:00Z'), match: 'CAPH Q19', duration: undefined });
	// Named by its file until Cloud has a camera for it
	expect(missingFiles(practice!)).toMatchObject([{ camera: 'pit.mov', missing: true }]);
});

test('treats wrapped durations from older builds as missing without dropping valid long runs', () => {
	const runs = cloudRuns(
		cloud(
			[run('wrapped', { duration: 18_446_744_071_709 }), run('long', { duration: 91_245.6 })],
			[
				file('q18', 'wrapped', { kind: 'log', path: `2027/CAPH/Q18/${q18}` }),
				file('q19', 'long', { kind: 'log', path: `2027/CAPH/Q19/${q19}` }),
			],
		),
		undefined,
	);
	expect(runs.map(({ id, duration }) => [id, duration])).toEqual([
		['long', 91_245.6],
		['wrapped', undefined],
	]);
});

test('merges local runs into runs in Cloud by log name, even when moved in storage', () => {
	const stored = cloudRuns(
		cloud([run('q18')], [file('a', 'q18', { kind: 'log', path: `misplaced/${q18}`, size: 100 })]),
		undefined,
	);
	const local = [
		{
			folder: '2027/CAPH/Q18',
			start: 0,
			match: 'CAPH Q18',
			kind: 'qualification' as const,
			event: 'CAPH',
			logs: [
				{ name: q18, size: 100, path: `/sync/2027/CAPH/Q18/${q18}` },
				{ name: q18Hoot, size: 50, path: `/sync/2027/CAPH/Q18/${q18Hoot}` },
			],
			videos: [],
		},
		{
			folder: '2027/CAPH/Q19',
			start: 1,
			match: 'CAPH Q19',
			kind: 'qualification' as const,
			event: 'CAPH',
			logs: [{ name: q19, size: 80, path: `/sync/2027/CAPH/Q19/${q19}` }],
			videos: [],
		},
	];

	const merged = mergeRuns(local, stored);
	expect(merged).toHaveLength(2);
	const q18Run = merged.find((other) => other.id === 'q18')!;
	expect(q18Run.logs.map((log) => [log.name, log.stored, log.path])).toEqual([
		[q18, `misplaced/${q18}`, `/sync/2027/CAPH/Q18/${q18}`],
		[q18Hoot, undefined, `/sync/2027/CAPH/Q18/${q18Hoot}`],
	]);
	// The HOOT log isn't uploaded yet
	expect(isUploaded(q18Run)).toBe(false);
	expect(isUploaded(merged.find((other) => other.folder === '2027/CAPH/Q19')!)).toBe(false);
});

test('a video in the folder of a run whose logs are only on this computer is part of that run', () => {
	const stored = cloudRuns(
		cloud(
			[run('phone'), run('other')],
			[
				file('phone', 'phone', { kind: 'video', path: '2027/CAPH/Q19/phone.mov', camera: 'Phone' }),
				file('other', 'other', { kind: 'video', path: '2027/2027-03-13/Unsorted/other.mov' }),
			],
		),
		undefined,
	);
	const local = [
		{
			folder: '2027/CAPH/Q19',
			start: 1,
			match: 'CAPH Q19',
			kind: 'qualification' as const,
			event: 'CAPH',
			logs: [{ name: q19, size: 80, path: `/sync/2027/CAPH/Q19/${q19}` }],
			videos: [],
		},
	];
	const merged = mergeRuns(local, stored);
	expect(merged.map((other) => [other.folder, other.videos.map((video) => video.file)])).toEqual([
		['2027/2027-03-13/Unsorted', ['2027/2027-03-13/Unsorted/other.mov']],
		['2027/CAPH/Q19', ['2027/CAPH/Q19/phone.mov']],
	]);
});

test('runs without a date come before the rest', () => {
	const runs = cloudRuns(
		cloud(
			[run('q18'), run('phone'), run('pit')],
			[
				file('q18', 'q18', { kind: 'log', path: `2027/CAPH/Q18/${q18}`, size: 100 }),
				file('phone', 'phone', { kind: 'video', path: 'Videos/phone.mov' }),
				file('pit', 'pit', { kind: 'video', path: '2027/2027-03-14/Unsorted/pit.mov' }),
			],
		),
		undefined,
	);
	expect(runs.map((other) => other.id)).toEqual(['phone', 'pit', 'q18']);
});

test("a smaller copy in storage doesn't count as uploaded", () => {
	const stored = cloudRuns(
		cloud([run('q18')], [file('a', 'q18', { kind: 'log', path: `2027/CAPH/Q18/${q18}`, size: 60 })]),
		undefined,
	);
	const local = [
		{
			folder: '2027/CAPH/Q18',
			start: 0,
			match: 'CAPH Q18',
			kind: 'qualification' as const,
			event: 'CAPH',
			logs: [{ name: q18, size: 100, path: `/sync/${q18}` }],
			videos: [],
		},
	];
	const [merged] = mergeRuns(local, stored);
	expect(merged!.logs[0]).toMatchObject({ size: 100, stored: undefined });
	expect(isUploaded(merged!)).toBe(false);
});

test('recent runs open local copies during an outage without adding unavailable downloads', () => {
	const [match] = cloudRuns(
		cloud(
			[run('q18')],
			[
				file('robot', 'q18', { kind: 'log', path: q18, missing: true }),
				file('other', 'q18', { kind: 'log', path: 'other.wpilog' }),
				file('hoot', 'q18', { kind: 'log', path: q18Hoot }),
			],
		),
		undefined,
	);
	const local = {
		...match!,
		logs: [
			{ name: q18, path: `/logs/${q18}`, size: 1 },
			{ name: q18Hoot, path: `/logs/${q18Hoot}`, size: 1 },
		],
	};
	const [merged] = mergeRuns([local], [match!]);
	expect(recentRunLogs(merged!, { reachable: false }).map((log) => log.name)).toEqual([q18]);
	expect(recentRunLogs(merged!, { reachable: false, all: true }).map((log) => log.name)).toEqual([q18, q18Hoot]);
	expect(recentRunLogs(match!, { reachable: false })).toEqual([]);
});

test('a standalone file identifies a run only when its name is unambiguous', () => {
	const runs = cloudRuns(
		cloud(
			[run('a'), run('b')],
			[
				file('one', 'a', { kind: 'log', path: `a/${q18}` }),
				file('two', 'b', { kind: 'log', path: `b/${q18}` }),
				file('hoot', 'a', { kind: 'log', path: `a/${q18Hoot}`, size: 1 }),
			],
		),
		undefined,
	);
	expect(runForLog(runs, q18)).toBeUndefined();
	expect(runForLog(runs, q18, 'b')?.id).toBe('b');
	expect(runForLog(runs, q18Hoot)?.logs.map((log) => log.name)).toContain(q18);
	expect(runForLog(runs, q19)).toBeUndefined();

	const local = groupRuns([
		{ name: q18, size: 100, path: '/local/robot' },
		{ name: q18Hoot, size: 1, path: '/local/hoot' },
	])[0]!;
	for (const order of [runs, runs.toReversed()]) {
		const merged = mergeRuns([local], order);
		expect(merged.find((r) => r.id === undefined)?.logs).toEqual([local.logs[0]]);
		expect(merged.find((r) => r.id === 'a')?.logs.find((log) => log.name === q18Hoot)?.path).toBe('/local/hoot');
		const teamLogs = merged.filter((r) => r.id).flatMap((r) => r.logs);
		expect(teamLogs.filter((log) => log.name === q18).map((log) => log.path)).toEqual([undefined, undefined]);
	}
});

test('custom recordings open alone and stay supplementary when a robot log is present', () => {
	const [mixed, alone] = cloudRuns(
		cloud(
			[run('mixed'), run('alone', { duration: 12 })],
			[
				file('a', 'mixed', { kind: 'log', path: 'A.xyz' }),
				file('robot', 'mixed', { kind: 'log', path: q19 }),
				file('b', 'alone', { kind: 'log', path: 'REV_20270313_231205_CAPH_Q18.xyz' }),
			],
		),
		undefined,
	);
	expect(recentRunLogs(mixed!, { reachable: true }).map((log) => log.name)).toEqual([q19]);
	expect(mixed!.logs.map((log) => log.name)).toEqual([q19, 'A.xyz']);
	expect(alone).toMatchObject({ duration: 12, match: 'CAPH Q18' });
	expect(recentRunLogs(alone!, { reachable: true }).map((log) => log.name)).toEqual([
		'REV_20270313_231205_CAPH_Q18.xyz',
	]);
});

test('a longer team recording opens online while its shorter local copy remains available offline', () => {
	const stored = cloudRuns(cloud([run('a')], [file('log', 'a', { kind: 'log', path: q18, size: 100 })]), undefined);
	const local = [{ ...stored[0]!, logs: [{ name: q18, path: '/local/partial', size: 60 }] }];
	const [online] = mergeRuns(local, stored);
	expect(online!.logs[0]?.path).toBeUndefined();
	expect(online!.logs[0]).toMatchObject({ stored: q18, size: 100 });
	const [offline] = mergeRuns(local, stored, false);
	expect(recentRunLogs(offline!, { reachable: false })).toMatchObject([{ path: '/local/partial', size: 60 }]);
});

test('a missing team recording opens the largest local copy without supplementary logs', () => {
	const robot = file('robot', 'a', { kind: 'log', path: q18, missing: true, size: 110 });
	const bus = file('bus', 'a', { kind: 'log', path: q18Hoot, size: 50 });
	const stored = cloudRuns(cloud([run('a')], [robot, bus]), undefined);
	const copies = [
		{ name: q18, path: '/full', size: 100 },
		{ name: q18, path: '/partial', size: 60 },
	];
	for (const logs of [copies, copies.toReversed()]) {
		const [merged] = mergeRuns(groupRuns(logs), stored);
		expect(recentRunLogs(merged!, { reachable: true })).toMatchObject([{ path: '/full', size: 100 }]);
	}
});

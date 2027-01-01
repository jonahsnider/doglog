import { expect, test } from 'vite-plus/test';
import type { Id } from '../../../cloud/convex/_generated/dataModel';
import type { CloudRuns, ListedFile } from './cloud-runs.ts';
import { moveChanges, reconcile } from './reconcile.ts';

const q18 = 'WPILIB_20270313_231204_CAPH_Q18.wpilog';
const practice = 'WPILIB_20261112_203815.wpilog';
const practiceHoot = 'rio_2026-11-12_20-38-20.hoot';
const later = 'WPILIB_20261112_213000.wpilog';

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Cloud's IDs are strings, these stand in for them
const runId = (id: string) => id as Id<'runs'>;
const file = (id: string, inRun: string | undefined, fields: Omit<ListedFile, 'id' | 'runId'>): ListedFile => ({
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Cloud's IDs are strings, these stand in for them
	id: id as Id<'runFiles'>,
	...(inRun === undefined ? {} : { runId: runId(inRun) }),
	...fields,
});
const cloud = (files: ListedFile[]): CloudRuns => ({
	teamId: 'team',
	runs: [...new Set(files.flatMap((other) => (other.runId === undefined ? [] : [other.runId])))].map((id) => ({ id })),
	files,
});
const listed = (files: [string, number][]) => files.map(([path, size]) => ({ path, size, version: '1' }));

test('files in another layout group into runs by their names, not their folders', () => {
	const changes = reconcile(
		listed([
			[`2026/alpha-robot/2026-11-12/12-38-15/${practice}`, 100],
			[`2026/alpha-robot/2026-11-12/12-38-15/${practiceHoot}`, 50],
			[`logs/${practice}`, 100],
			[`logs/${later}`, 100],
			['.doglog/api-key', 40],
			['notes.txt', 3],
		]),
		cloud([]),
		0,
	);
	const added = changes.filter((change) => change.type === 'add');
	expect(added).toHaveLength(changes.length);
	const runs = new Map(added.map((change) => [change.path, change.run]));
	// The API key and other files aren't runs
	expect(new Set(runs.keys())).toEqual(
		new Set([
			`2026/alpha-robot/2026-11-12/12-38-15/${practice}`,
			`2026/alpha-robot/2026-11-12/12-38-15/${practiceHoot}`,
			`logs/${practice}`,
			`logs/${later}`,
		]),
	);
	// The HOOT log overlaps the practice log, so they're one run
	expect(runs.get(`2026/alpha-robot/2026-11-12/12-38-15/${practiceHoot}`)).toEqual(
		runs.get(`2026/alpha-robot/2026-11-12/12-38-15/${practice}`),
	);
	// A folder of every log is a run per log, and the same log in another folder is another run
	expect(new Set([...runs.values()].map((ref) => JSON.stringify(ref))).size).toBe(3);
});

test('a new log joins the run in Cloud it groups with, and a new video joins its folder’s only run', () => {
	const changes = reconcile(
		listed([
			[`practice/${practice}`, 100],
			[`practice/${practiceHoot}`, 50],
			['practice/stands.mp4', 900],
		]),
		cloud([file('log', 'p', { kind: 'log', path: `practice/${practice}`, size: 100 })]),
		0,
	);
	expect(changes).toEqual([
		{ type: 'add', kind: 'log', path: `practice/${practiceHoot}`, size: 50, run: { id: 'p' } },
		{ type: 'add', kind: 'video', path: 'practice/stands.mp4', size: 900, run: { id: 'p' } },
	]);
});

test('a file with the same name and size at one new path moved, a gone file with no match is missing', () => {
	const changes = reconcile(
		listed([
			['2027/CAPH/Q19/stands.mp4', 900],
			// Same name as the gone video but another size, so it's a new file
			['2027/CAPH/Q20/broadcast.mp4', 5],
		]),
		cloud([
			file('stands', 'q18', { kind: 'video', path: '2027/CAPH/Q18/stands.mp4', size: 900, camera: 'Stands' }),
			file('broadcast', 'q18', { kind: 'video', path: '2027/CAPH/Q18/broadcast.mp4', size: 4 }),
		]),
		1000,
	);
	expect(changes).toContainEqual({ type: 'move', from: '2027/CAPH/Q18/stands.mp4', to: '2027/CAPH/Q19/stands.mp4' });
	expect(changes).toContainEqual({
		type: 'missing',
		path: '2027/CAPH/Q18/broadcast.mp4',
		listedAt: 1000,
		fullListing: true,
	});
	expect(changes.filter((change) => change.type === 'add').map((change) => change.path)).toEqual([
		'2027/CAPH/Q20/broadcast.mp4',
	]);
});

test("two copies of a moved file aren't guessed between", () => {
	const changes = reconcile(
		listed([
			['a/stands.mp4', 900],
			['b/stands.mp4', 900],
		]),
		cloud([file('stands', 'q18', { kind: 'video', path: 'old/stands.mp4', size: 900 })]),
		0,
	);
	expect(changes.map((change) => change.type).toSorted((a, b) => a.localeCompare(b))).toEqual([
		'add',
		'add',
		'missing',
	]);
});

test('a missing file found again, and a file the API added without a run, are settled', () => {
	const changes = reconcile(
		listed([
			[`2027/CAPH/Q18/${q18}`, 100],
			['2027/CAPH/Q18/stands.mp4', 900],
		]),
		cloud([
			file('log', 'q18', { kind: 'log', path: `2027/CAPH/Q18/${q18}`, size: 100, missing: true }),
			file('video', undefined, { kind: 'video', path: '2027/CAPH/Q18/stands.mp4', size: 900, camera: 'Stands' }),
		]),
		0,
	);
	expect(changes).toEqual([
		{ type: 'found', path: `2027/CAPH/Q18/${q18}` },
		{ type: 'assign', file: { id: 'video' }, run: { id: 'q18' } },
	]);
});

test('a video that was a run of its own joins its folder’s run once the folder has a log', () => {
	const changes = reconcile(
		listed([
			[`2027/CAPH/Q18/${q18}`, 100],
			['2027/CAPH/Q18/stands.mp4', 900],
		]),
		cloud([
			file('log', 'q18', { kind: 'log', path: `2027/CAPH/Q18/${q18}`, size: 100 }),
			file('video', 'own', { kind: 'video', path: '2027/CAPH/Q18/stands.mp4', size: 900 }),
		]),
		0,
	);
	expect(changes).toEqual([{ type: 'assign', file: { id: 'video' }, run: { id: 'q18' } }]);
});

test("renaming a run's folder keeps its run, and moving a log into another run's folder joins it", () => {
	const files = cloud([
		file('a', 'p', { kind: 'log', path: `practice/${practice}`, size: 100 }),
		file('b', 'p', { kind: 'log', path: `practice/${practiceHoot}`, size: 50 }),
		file('c', 'other', { kind: 'log', path: `elsewhere/${practice}`, size: 10 }),
	]);
	expect(
		moveChanges(
			files,
			new Map([
				[`practice/${practice}`, `renamed/${practice}`],
				[`practice/${practiceHoot}`, `renamed/${practiceHoot}`],
			]),
		),
	).toEqual([
		{ type: 'move', from: `practice/${practice}`, to: `renamed/${practice}`, run: undefined },
		{ type: 'move', from: `practice/${practiceHoot}`, to: `renamed/${practiceHoot}`, run: undefined },
	]);
	expect(moveChanges(files, new Map([[`practice/${practiceHoot}`, `elsewhere/${practiceHoot}`]]))).toEqual([
		{ type: 'move', from: `practice/${practiceHoot}`, to: `elsewhere/${practiceHoot}`, run: { id: 'other' } },
	]);
});

test('team suffixes discover recordings by name and group them only within their folder', () => {
	const custom = 'FRC_20261112_203822.CAN.BIN';
	const match = 'REV_20270313_231205_CAPH_Q18.can.bin';
	const changes = reconcile(
		listed([
			[practice, 10],
			[q18, 12],
			[custom, 3],
			[match, 4],
			['a/test.can.bin', 5],
			['b/test.can.bin', 6],
			['a/other.can.bin', 7],
			['notes.bin', 8],
			['.doglog/test.can.bin', 9],
		]),
		cloud([]),
		0,
		['.can.bin'],
	);
	const added = changes.filter((change) => change.type === 'add');
	expect(added.every((change) => change.kind === 'log')).toBe(true);
	expect(added).toHaveLength(7);
	const runs = new Map(added.map(({ path, run }) => [path, run]));
	expect(runs.get(custom)).toEqual(runs.get(practice));
	expect(runs.get(match)).toEqual(runs.get(q18));
	expect(new Set(added.map(({ run }) => JSON.stringify(run))).size).toBe(5);
});

test('without a parser known recordings stay visible, move and return, but new ones are ignored', () => {
	const files = cloud([
		file('a', 'one', { kind: 'log', path: 'present.xyz', size: 1 }),
		file('b', 'two', { kind: 'log', path: 'returned.xyz', size: 2, missing: true }),
		file('c', 'three', { kind: 'log', path: 'old/moved.xyz', size: 3 }),
		file('d', 'four', { kind: 'log', path: 'absent.xyz', size: 4 }),
	]);
	expect(
		reconcile(
			listed([
				['present.xyz', 1],
				['returned.xyz', 2],
				['new/moved.xyz', 3],
				['new.xyz', 4],
			]),
			files,
			10,
		),
	).toEqual([
		{ type: 'move', from: 'old/moved.xyz', to: 'new/moved.xyz', run: undefined },
		{ type: 'missing', path: 'absent.xyz', listedAt: 10, fullListing: true },
		{ type: 'found', path: 'returned.xyz' },
	]);
});

test('a replacement at an existing path refreshes its size only from a newer listing', () => {
	const path = `2027/CAPH/Q18/${q18}`;
	const current = cloud([file('log', 'q18', { kind: 'log', path, size: 100, changedAt: 10 })]);
	expect(reconcile(listed([[path, 125]]), current, 11)).toEqual([
		{ type: 'found', path, observation: { size: 125, listedAt: 11 } },
	]);
	expect(reconcile(listed([[path, 80]]), current, 9)).toEqual([]);
	expect(reconcile(listed([[path, 100]]), current, 11)).toEqual([]);
});

test('two recordings an hour apart stay separate when the local hour repeats', () => {
	const first = 'logs/WPILIB_20261101_083000.wpilog';
	const second = 'logs/WPILIB_20261101_093000.wpilog';
	const changes = reconcile(
		listed([
			[first, 1],
			[second, 1],
		]),
		cloud([]),
		0,
	).filter((change) => change.type === 'add');
	expect(changes).toHaveLength(2);
	expect(changes[0]!.run).not.toEqual(changes[1]!.run);
});

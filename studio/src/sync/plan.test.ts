import { describe, expect, test } from 'vite-plus/test';
import { type RemoteLog, type SyncFilter, planSync } from './plan.ts';

const now = Date.parse('2026-03-20T12:00:00Z');
const noFilter: SyncFilter = { days: 30, officialOnly: false, capBytes: undefined };

function remote(name: string, size: number): RemoteLog {
	return { path: `/U/logs/${name}`, name, size };
}

const practice = 'FRC_20260318_090000.wpilog';
const qual = 'FRC_20260319_143000_CAPH_Q12.wpilog';
const current = 'FRC_20260320_110000.wpilog';
const old = 'FRC_20250315_143000_CAPH_Q12.wpilog';

test('downloads new logs newest first', () => {
	const plan = planSync([remote(practice, 100), remote(current, 300), remote(qual, 200)], [], noFilter, now);
	expect(plan.downloads.map(({ log, offset }) => [log.name, offset])).toEqual([
		[current, 0],
		[qual, 0],
		[practice, 0],
	]);
	expect(plan.deletions).toEqual([]);
});

test('downloads the parts of a split log newest first', () => {
	const parts = [qual, qual.replace('.wpilog', '.2.wpilog'), qual.replace('.wpilog', '.10.wpilog')];
	const plan = planSync(
		parts.map((name) => remote(name, 100)),
		[],
		{ ...noFilter, officialOnly: true },
		now,
	);
	expect(plan.downloads.map(({ log }) => log.name)).toEqual(parts.toReversed());
});

test('skips logs that are already synced and resumes ones that grew', () => {
	const plan = planSync(
		[remote(practice, 100), remote(current, 300)],
		[
			{ name: practice, size: 100, dir: '' },
			{ name: current, size: 120, dir: '' },
		],
		noFilter,
		now,
	);
	expect(plan.downloads.map(({ log, offset }) => [log.name, offset])).toEqual([[current, 120]]);
});

test('ignores logs without a recognized name', () => {
	const plan = planSync(
		[remote('FRC_TBD_3f2a9c0d1e4b5a6c.wpilog', 100), remote('match.wpilog', 100)],
		[{ name: 'match.wpilog', size: 100, dir: '' }],
		{ ...noFilter, capBytes: 0 },
		now,
	);
	expect(plan).toEqual({ downloads: [], deletions: [], logs: [], waitingToDelete: false });
});

describe('filter', () => {
	test('skips logs older than the number of days', () => {
		const plan = planSync([remote(old, 100), remote(practice, 100)], [], { ...noFilter, days: 14 }, now);
		expect(plan.downloads.map(({ log }) => log.name)).toEqual([practice]);
	});

	test('only official matches', () => {
		const plan = planSync([remote(qual, 100), remote(practice, 100)], [], { ...noFilter, officialOnly: true }, now);
		expect(plan.downloads.map(({ log }) => log.name)).toEqual([qual]);
	});

	test("doesn't delete or keep downloading logs that no longer pass", () => {
		const plan = planSync(
			[remote(practice, 300)],
			[{ name: practice, size: 100, dir: '' }],
			{ ...noFilter, officialOnly: true },
			now,
		);
		expect(plan.downloads).toEqual([]);
		expect(plan.deletions).toEqual([]);
		expect(plan.logs.map(({ name, state }) => [name, state])).toEqual([[practice, 'synced']]);
	});
});

describe('storage limit', () => {
	test('keeps the newest logs that fit and deletes older ones', () => {
		const plan = planSync(
			[remote(current, 300), remote(qual, 200), remote(practice, 100)],
			[
				{ name: qual, size: 200, dir: '' },
				{ name: practice, size: 100, dir: '' },
				{ name: old, size: 50, dir: '' },
			],
			{ ...noFilter, capBytes: 550 },
			now,
		);
		expect(plan.downloads.map(({ log }) => log.name)).toEqual([current]);
		expect(plan.deletions.map(({ name }) => name)).toEqual([practice, old]);
		expect(plan.logs.map(({ name, state }) => [name, state])).toEqual([
			[current, 'queued'],
			[qual, 'synced'],
		]);
	});

	test('shows logs that would be synced if they fit', () => {
		const plan = planSync([remote(current, 300), remote(qual, 200)], [], { ...noFilter, capBytes: 400 }, now);
		expect(plan.logs.map(({ name, state }) => [name, state])).toEqual([
			[current, 'queued'],
			[qual, 'over-limit'],
		]);
	});

	test("doesn't download logs that would be deleted", () => {
		const plan = planSync([remote(current, 300), remote(qual, 200)], [], { ...noFilter, capBytes: 400 }, now);
		expect(plan.downloads.map(({ log }) => log.name)).toEqual([current]);
		// Running again after the download makes the same choice, so nothing is downloaded and deleted over and over
		const next = planSync(
			[remote(current, 300), remote(qual, 200)],
			[{ name: current, size: 300, dir: '' }],
			{ ...noFilter, capBytes: 400 },
			now,
		);
		expect(next.downloads).toEqual([]);
		expect(next.deletions).toEqual([]);
	});

	test('counts logs that are only on this computer', () => {
		const plan = planSync(
			[remote(current, 300)],
			[{ name: qual, size: 200, dir: '' }],
			{ ...noFilter, capBytes: 400 },
			now,
		);
		expect(plan.downloads.map(({ log }) => log.name)).toEqual([current]);
		expect(plan.deletions.map(({ name }) => name)).toEqual([qual]);
	});

	test("keeps logs that can't be deleted yet, and deletes older ones that can", () => {
		const plan = planSync(
			[remote(current, 300)],
			[
				{ name: qual, size: 200, dir: '' },
				{ name: practice, size: 100, dir: '' },
			],
			// The newer log isn't uploaded, so the older uploaded one makes room for the new log
			{ ...noFilter, capBytes: 500, canDelete: (log) => log.name === practice },
			now,
		);
		expect(plan.downloads.map(({ log }) => log.name)).toEqual([current]);
		expect(plan.deletions.map((log) => log.name)).toEqual([practice]);
		expect(plan.waitingToDelete).toBe(false);
	});

	test("waits when only logs that can't be deleted are left", () => {
		const plan = planSync(
			[remote(current, 300)],
			[{ name: qual, size: 400, dir: '' }],
			{ ...noFilter, capBytes: 500, canDelete: () => false },
			now,
		);
		expect(plan.downloads).toEqual([]);
		expect(plan.deletions).toEqual([]);
		expect(plan.waitingToDelete).toBe(true);
	});

	test('never deletes files with other names', () => {
		const files = ['notes.wpilog', current.toUpperCase()].map((name) => ({ name, size: 1000, dir: '' }));
		const plan = planSync([], files, { ...noFilter, capBytes: 0 }, now);
		expect(plan.deletions).toEqual([]);
	});
});

test('syncs dated REV logs and skips temporary names', () => {
	const rev = 'REV_20260319_143000_CAPH_Q12.revlog';
	const plan = planSync([remote(rev, 100), remote('REV_TBD_123.revlog', 100)], [], noFilter, now);
	expect(plan.downloads.map(({ log }) => log.name)).toEqual([rev]);
});

test('resumes from the largest local copy regardless of directory order', () => {
	const full = { name: current, size: 200, dir: 'first' };
	const partial = { name: current, size: 100, dir: 'second' };
	for (const copies of [
		[full, partial],
		[partial, full],
	]) {
		expect(planSync([remote(current, 300)], copies, noFilter, now).downloads).toMatchObject([
			{ offset: 200, local: full },
		]);
	}
});

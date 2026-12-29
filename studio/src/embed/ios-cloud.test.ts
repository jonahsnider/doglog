// oxlint-disable landmines/no-test-doubles -- Node has no web view or script message handler.
import { expect, test, vi } from 'vite-plus/test';
import type { Id } from '../../../cloud/convex/_generated/dataModel';
import { cloudAccountStore } from '@/cloud/session';
import { teamStorageStore } from '@/storage/team-storage';
import { cloudRunsStore } from '@/storage/cloud-runs';

vi.stubEnv('VITE_CONVEX_URL', 'https://example.invalid');
vi.stubGlobal('location', new URL('studio://localhost/embed/index.html?cloud'));
const { recentRuns, runDays, linkedLogs } = await import('./ios-runs');
const { startCloudBridge } = await import('./ios-cloud');

test('cached logs stay private until a signed-in account has a verified team', async ({ onTestFinished }) => {
	onTestFinished(() => {
		cloudAccountStore.set(null);
		teamStorageStore.set(null);
		vi.unstubAllGlobals();
		vi.unstubAllEnvs();
	});
	teamStorageStore.set({
		teamId: 'old',
		connection: {
			kind: 's3',
			provider: 'other',
			endpoint: 'https://example.invalid',
			region: 'auto',
			bucket: 'logs',
			root: '',
			accessKeyId: 'test',
			secretAccessKey: 'private',
		},
	});
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- ID of the cached run
	const runId = 'run' as Id<'runs'>;
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- ID of the cached log
	const id = 'stale' as Id<'runFiles'>;
	cloudRunsStore.set({
		teamId: 'old',
		syncedAt: 1,
		position: { runs: 1n, runFiles: 1n, runDeletions: 0n },
		runs: [{ id: runId }],
		files: [{ id, runId, kind: 'log', path: 'practice.wpilog' }],
	});

	const states: unknown[] = [];
	const page: EventTarget & {
		studioCloud?: {
			setUnit(key: string, value: string): Promise<void>;
			setSharingName(name: string): void;
			download(id: string): Promise<number>;
			recentRuns(local: []): unknown[];
			uploadLogs(logs: { localPath: string; name: string; size: number; fingerprint: string }[]): Promise<void>;
		};
	} = new EventTarget();
	vi.stubGlobal('window', page);
	vi.stubGlobal('webkit', { messageHandlers: { cloudState: { postMessage: (state: unknown) => states.push(state) } } });
	startCloudBridge(() => Promise.reject(new Error('Unexpected link')));
	expect(states.at(-1)).toMatchObject({ signedIn: false, ready: false, dashboards: [], days: [], hasOlder: false });
	await page.studioCloud!.setUnit('distance', 'cm');
	page.studioCloud!.setSharingName('Scout');
	expect(states.at(-1)).toMatchObject({ units: { distance: 'cm' }, sharingName: 'Scout' });
	cloudAccountStore.set({ displayName: null, units: { distance: 'in' } });
	expect(states.at(-1)).toMatchObject({ units: { distance: 'in' }, unitsReadOnly: true });
	cloudAccountStore.set(null);
	expect(states.at(-1)).toMatchObject({ units: { distance: 'cm' } });
	await page.studioCloud!.setUnit('distance', 'auto');
	expect(states.at(-1)).toHaveProperty('units', {});
	page.studioCloud!.setSharingName('');
	cloudAccountStore.set({ displayName: null });
	expect(states.at(-1)).toMatchObject({ signedIn: true, ready: false, dashboards: [], days: [], hasOlder: false });
	expect(page.studioCloud!.recentRuns([])).toEqual([]);
	await expect(
		page.studioCloud!.uploadLogs([
			{ localPath: 'opaque', name: 'practice.wpilog', size: 1, fingerprint: 'a'.repeat(64) },
		]),
	).rejects.toThrow('unavailable');
	await expect(page.studioCloud!.download(id)).rejects.toThrow('unavailable');
});

const id = <Table extends 'runs' | 'runFiles'>(value: string) =>
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Opaque database IDs in a local fixture
	value as Id<Table>;

test('team logs group companion files by run and keep undated runs separate', () => {
	const runId = id<'runs'>('match');
	const practice = id<'runs'>('practice');
	const undated = id<'runs'>('unknown');
	const days = runDays({
		teamId: 'team',
		runs: [
			{ id: practice, start: '2026-03-07T09:00:00', duration: 65 },
			{ id: runId, start: '2026-03-07T10:00:00', event: 'CAPH', match: 'Q12' },
			{ id: undated },
		],
		files: [
			{ id: id('a'), runId, kind: 'log', path: 'Q12/robot.wpilog' },
			{ id: id('b'), runId, kind: 'log', path: 'motor.hoot' },
			{ id: id('c'), runId, kind: 'log', path: 'missing.wpilog', missing: true },
			{ id: id('d'), runId: practice, kind: 'log', path: 'practice.wpilog' },
			{ id: id('e'), runId: undated, kind: 'log', path: 'raw.wpilog' },
		],
	});
	expect(days).toHaveLength(2);
	expect(days.find((item) => item.date !== 'No date')?.runs).toMatchObject([
		{ match: 'CAPH Q12', logs: [{ name: 'robot.wpilog', path: 'Q12/robot.wpilog' }, { name: 'motor.hoot' }] },
		{ duration: 65 },
	]);
	expect(days.find((item) => item.date === 'No date')).toMatchObject({ date: 'No date', runs: [{ time: null }] });
});

test('run links open robot logs, file links open only their target and folders respect path boundaries', () => {
	const runId = id<'runs'>('12345678901234567890');
	const data = {
		teamId: 'team',
		runs: [{ id: runId }],
		files: [
			{ id: id<'runFiles'>('a'), runId, kind: 'log', path: 'Q1/robot.wpilog' },
			{ id: id<'runFiles'>('b'), runId, kind: 'log', path: 'Q1/motor 1.hoot' },
			{ id: id<'runFiles'>('c'), runId, kind: 'log', path: 'Q1/missing.wpilog', missing: true },
			{ id: id<'runFiles'>('d'), runId: id<'runs'>('other'), kind: 'log', path: 'Q10/robot.wpilog' },
		],
	} satisfies Parameters<typeof linkedLogs>[0];
	expect(linkedLogs(data, `/runs/${runId}/CAPH-Q1`)).toEqual({ ids: ['a'] });
	expect(linkedLogs(data, '/logs/Q1/motor%201.hoot')).toEqual({ ids: ['b'] });
	expect(linkedLogs(data, '/logs/Q1')).toEqual({ ids: ['a', 'b'], folder: 'Q1' });
	expect(linkedLogs(data, '/logs/Q1/missing.wpilog')).toEqual({ ids: [] });
});

test('recent runs group local logs and open the robot log by path without Cloud', () => {
	const name = 'WPILIB_20270313_231204_CAPH_Q18.wpilog';
	const path = `/sync/${name}`;
	const runs = recentRuns(
		[
			{ name: 'CAPH_Q18_rio_2027-03-13_23-12-04.hoot', path: '/sync/motor.hoot', size: 20 },
			{ name, path, size: 100 },
		],
		undefined,
	);
	expect(runs).toMatchObject([
		{
			id: path,
			match: 'CAPH Q18',
			event: 'CAPH',
			kind: 'qualification',
			files: '2 logs',
			logs: [{ id: path, name, size: 100, localPath: path }],
		},
	]);
});

test('recent runs merge local copies with team files, newest first and undated last', () => {
	const name = 'WPILIB_20270313_231204_CAPH_Q18.wpilog';
	const path = `/sync/${name}`;
	const runId = id<'runs'>('match');
	const other = id<'runs'>('other');
	const undated = id<'runs'>('undated');
	const runs = recentRuns([{ name, path, size: 100 }], {
		teamId: 'team',
		runs: [{ id: runId, duration: 140 }, { id: other, start: '2027-03-14T10:00:00' }, { id: undated }],
		files: [
			{ id: id('a'), runId, kind: 'log', path: `moved/${name}`, size: 100 },
			{ id: id('b'), runId: other, kind: 'log', path: 'practice.wpilog' },
			{ id: id('c'), runId: undated, kind: 'log', path: 'raw.wpilog' },
			{ id: id('d'), runId: undated, kind: 'log', path: 'missing.wpilog', missing: true },
		],
	});
	expect(runs).toMatchObject([
		{ id: other, logs: [{ id: 'b', name: 'practice.wpilog' }] },
		{ id: runId, duration: 140, files: '', length: '~2 minutes', logs: [{ id: 'a', name, localPath: path }] },
		{ id: undated, date: 'No date', time: null, files: '2 logs', logs: [{ id: 'c' }] },
	]);
});

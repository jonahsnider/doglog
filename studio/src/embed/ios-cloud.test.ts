// oxlint-disable landmines/no-test-doubles -- Node has no web view or script message handler.
import { expect, test, vi } from 'vite-plus/test';
import type { Id } from '../../../cloud/convex/_generated/dataModel';
import { cloudAccountStore } from '@/cloud/session';
import { teamStorageStore } from '@/storage/team-storage';
import { cloudRunsStore } from '@/storage/cloud-runs';

vi.stubEnv('VITE_CONVEX_URL', 'https://example.invalid');
vi.stubGlobal('location', new URL('studio://localhost/embed/index.html?cloud'));
// Nothing is saved on the device
vi.stubGlobal('indexedDB', { open: () => ({}) });
const { recentRuns, runDays, linkedLogs, moreLogs, storageReachable, watchNativeListing } = await import('./ios-runs');
const { startCloudBridge } = await import('./ios-cloud');
const { listingQuery, queryClient } = await import('@/storage/listing');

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

test('searching older runs by folder keeps matches even when the filename and event do not match', () => {
	const runId = id<'runs'>('archive');
	const days = runDays({
		teamId: 'team',
		runs: [{ id: runId }],
		files: [{ id: id('a'), runId, kind: 'log', path: '2023/Offseason/robot.wpilog' }],
	});
	const run = days[0]!.runs[0]!;
	expect(run.logs[0]!.name).toBe('robot.wpilog');
	expect(run.searchText).toContain('2023/Offseason/robot.wpilog');
});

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
			matchCode: 'Q18',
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
		{ id: runId, duration: 140, files: '', length: '2 minutes', logs: [{ id: 'a', name, localPath: path }] },
		{ id: undated, date: 'No date', time: null, files: '2 logs', logs: [{ id: 'c' }] },
	]);
});

test('opening a run picks its robot logs, and the rest are offered until they open', () => {
	const runId = id<'runs'>('12345678901234567890');
	const other = id<'runs'>('09876543210987654321');
	const robot = 'WPILIB_20270313_231204_CAPH_Q18.wpilog';
	const file = (name: string, run: Id<'runs'>, path: string) =>
		({ id: id<'runFiles'>(name), runId: run, kind: 'log', path, size: 1_000_000 }) as const;
	const data = {
		teamId: 'team',
		runs: [
			{ id: runId, start: '2027-03-13T23:12:04', event: 'CAPH', match: 'Q18' },
			{ id: other, start: '2027-03-12T10:00:00' },
		],
		files: [
			file('a', runId, `Q18/${robot}`),
			file('b', runId, 'Q18/rio.hoot'),
			file('c', runId, 'Q18/canivore.hoot'),
			file('d', other, 'practice/only.hoot'),
			// The same name in two runs
			file('e', other, 'practice/rio.hoot'),
		],
	} satisfies Parameters<typeof moreLogs>[0];
	expect(runDays(data).flatMap((day) => day.runs)).toMatchObject([
		{ kind: 'qualification', link: `https://doglog.studio/runs/${runId}/CAPH-Q18`, defaultLogs: ['a'] },
		{ kind: 'other', defaultLogs: ['d', 'e'] },
	]);

	const local = { id: 'local', fileName: robot };
	expect(moreLogs(data, [local, { id: 'unrelated', fileName: 'x.wpilog' }])).toMatchObject([
		{ source: 'local', run: runId, title: '2 more logs', logs: [{ id: 'c' }, { id: 'b' }] },
	]);
	// Shown below the run's last open log
	const rio = { id: 'rio', fileName: 'rio.hoot', fileId: 'b' };
	expect(moreLogs(data, [local, rio])).toMatchObject([{ source: 'rio', title: '1 more log', logs: [{ id: 'c' }] }]);
	expect(moreLogs(data, [local, rio, { id: 'last', fileName: 'canivore.hoot' }])).toEqual([]);
	// The name alone doesn't say which run it's from
	expect(moreLogs(data, [{ id: 'rio', fileName: 'rio.hoot' }])).toEqual([]);
});

test('team logs with the same name are told apart by ID', () => {
	const q12 = id<'runs'>('12345678901234567890');
	const q13 = id<'runs'>('09876543210987654321');
	const name = 'WPILIB_20270313_231204.wpilog';
	const file = (fileId: string, runId: Id<'runs'>, path: string) =>
		({ id: id<'runFiles'>(fileId), runId, kind: 'log', path, size: 100 }) as const;
	const data = {
		teamId: 'team',
		runs: [{ id: q12 }, { id: q13 }],
		files: [
			file('a', q12, `Q12/${name}`),
			file('b', q12, 'Q12/rio.hoot'),
			file('c', q13, `Q13/${name}`),
			file('d', q13, 'Q13/canivore.hoot'),
			file('e', q13, `Q13/copy/${name}`),
		],
	} satisfies Parameters<typeof moreLogs>[0];
	const offered = (sources: Parameters<typeof moreLogs>[1]) =>
		moreLogs(data, sources).map(({ source, logs }) => [source, logs.map((log) => log.id).toSorted()]);

	// Q12's log being open doesn't hide the ones in Q13 with its name
	expect(
		offered([
			{ id: 'q12', fileName: name, fileId: 'a' },
			{ id: 'q13', fileName: 'canivore.hoot', fileId: 'd' },
		]),
	).toEqual([
		['q12', ['b']],
		['q13', ['c', 'e']],
	]);
	expect(offered([{ id: 'q13', fileName: name, fileId: 'e' }])).toEqual([['q13', ['c', 'd']]]);
	// Neither a copy on the device nor a removed team log is taken for another with its name
	expect(offered([{ id: 'local', fileName: name }])).toEqual([]);
	expect(offered([{ id: 'removed', fileName: 'rio.hoot', fileId: 'gone' }])).toEqual([]);

	const runs = recentRuns([{ name, path: '/sync/copy', size: 100 }], data);
	expect(runs.flatMap((run) => run.logs).filter((log) => log.localPath !== undefined)).toEqual([
		{ id: '/sync/copy', name, size: 100, path: undefined, localPath: '/sync/copy' },
	]);
	expect(runs.find((run) => run.id === q12)?.logs).toMatchObject([{ id: 'a', path: `Q12/${name}` }]);
});

test('native recent runs refresh when storage fails and recovers with unchanged Cloud runs', ({ onTestFinished }) => {
	const name = 'WPILIB_20270313_231204_CAPH_Q18.wpilog';
	const runId = id<'runs'>('match');
	const data = {
		teamId: 'team',
		runs: [{ id: runId }],
		files: [{ id: id<'runFiles'>('a'), runId, kind: 'log', path: name, size: 100 }],
	} satisfies Parameters<typeof recentRuns>[1];
	const local = [{ name, path: '/local/copy', size: 60 }];
	const storage = {
		teamId: 'team',
		connection: { kind: 'sftp', host: 'robot.local', username: 'team', port: 22, root: '/logs' },
	} as const;
	const { queryKey } = listingQuery(storage.connection);
	const selected = () => recentRuns(local, data, storageReachable(storage))[0]!.logs[0]!;
	const logs = [selected()];
	const stop = watchNativeListing(
		() => storage,
		() => {
			logs.push(selected());
		},
	);
	onTestFinished(() => {
		stop();
		queryClient.removeQueries({ queryKey });
	});
	queryClient.setQueryData(queryKey, { files: [], at: 1, error: 'offline' });
	queryClient.setQueryData(queryKey, { files: [], at: 2 });
	expect(logs.map((log) => log.localPath)).toEqual([undefined, '/local/copy', undefined]);
	expect(logs.map((log) => log.size)).toEqual([100, 60, 100]);
});

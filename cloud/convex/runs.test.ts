import { registerCore, sessionIdentity } from '@convex-dev/auth/test';
import type { FunctionReturnType } from 'convex/server';
import mcpSchema from '../node_modules/@convex-dev/mcp/src/component/schema.ts';
import { convexTest, type TestConvex } from 'convex-test';
import { afterEach, expect, test, vi } from 'vite-plus/test';
import { api, components, internal } from './_generated/api';
import type { ListedFile, ListedRun } from './runs';
import schema from './schema';

const modules = import.meta.glob('./**/*.ts');

afterEach(() => {
	vi.unstubAllEnvs();
	vi.useRealTimers();
});

async function signIn(t: TestConvex<typeof schema>) {
	const userId = await t.run((ctx) => ctx.db.insert('users', {}));
	const tokens = await t.mutation(components.auth.public._internal_dangerous_signIn, {
		userId,
		componentPath: 'authPasskey',
		claims: { method: 'passkey', profile: {} },
		accessTokenTtlSeconds: 300,
		refreshInactivityTimeoutSeconds: 3600,
		sessionMaxLifetimeSeconds: 3600,
	});
	return { userId, client: t.withIdentity(sessionIdentity(tokens)) };
}

async function setupTeam() {
	vi.stubEnv('CONVEX_CLOUD_URL', 'https://convex.example.test');
	const t = convexTest(schema, modules);
	registerCore(t);
	// Without the component's own `register`, whose source doesn't type-check from here. Members' agent connections are
	// read and revoked as they leave, which doesn't reach the component's rate limiter.
	t.registerComponent('mcp', mcpSchema, import.meta.glob('../node_modules/@convex-dev/mcp/src/component/**/*.ts'));
	const admin = await signIn(t);
	const member = await signIn(t);
	const outsider = await signIn(t);
	const teamId = await admin.client.mutation(api.teams.create, { name: 'Robodogs' });
	const memberId = await t.run(async (ctx) => {
		await ctx.db.insert('storageConnections', { teamId, connection: '{}' });
		return ctx.db.insert('memberships', { userId: member.userId, teamId, role: 'member' });
	});
	return { t, admin, member, memberId, outsider, teamId };
}

type Client = Awaited<ReturnType<typeof signIn>>['client'];

/**
 * Follows the team's runs through `changes` like Studio does: each call gets what changed since the last, a page of
 * one at a time, and returns every run and file. `null` outside a team.
 */
function follow(client: Client) {
	const runs = new Map<string, ListedRun>();
	const files = new Map<string, ListedFile>();
	const after: { runs?: bigint; runFiles?: bigint; runDeletions?: bigint } = {};
	return async () => {
		for (const table of ['runs', 'runFiles', 'runDeletions'] as const) {
			let cursor: string | null = null;
			for (;;) {
				const page: FunctionReturnType<typeof api.runs.changes> = await client.query(api.runs.changes, {
					table,
					after: after[table],
					paginationOpts: { numItems: 1, cursor },
					snapshot: true,
				});
				if (!page) {
					return null;
				}
				for (const run of page.runs) {
					runs.set(run.id, run);
				}
				for (const file of page.files) {
					files.set(file.id, file);
				}
				for (const deletion of page.deletions) {
					(deletion.table === 'runs' ? runs : files).delete(deletion.id);
				}
				if (page.isDone) {
					after[table] = page.snapshotTs;
					break;
				}
				cursor = page.continueCursor;
			}
		}
		return { runs: [...runs.values()], files: [...files.values()] };
	};
}

const q18 = 'WPILIB_20270313_231204_CAPH_Q18.wpilog';
const hoot = 'CAPH_Q18_rio_2027-03-13_23-12-04.hoot';

test('supplementary details fill only fields still missing when the change arrives', async () => {
	const { admin, member } = await setupTeam();
	await admin.client.mutation(api.runs.apply, {
		changes: [{ type: 'add', kind: 'log', path: q18, run: { key: 'Q18' }, details: { duration: 154, auto: false } }],
	});
	const sync = follow(member.client);
	const run = { id: (await sync())!.runs[0]!.id };
	await member.client.mutation(api.runs.apply, {
		changes: [{ type: 'details', run, fillMissing: true, details: { duration: 30, auto: true, team: 581 } }],
	});
	expect((await sync())?.runs[0]).toMatchObject({ duration: 154, auto: false, team: 581 });
	await admin.client.mutation(api.runs.apply, {
		changes: [{ type: 'details', run, details: { team: 254 } }],
	});
	expect((await sync())?.runs[0]?.team).toBe(254);
});

test('devices adding files to a run by its key make one run, which goes with its last file', async () => {
	const { admin, member, outsider } = await setupTeam();
	const run = { key: '2027/CAPH/Q18|CAPH Q18' };
	await admin.client.mutation(api.runs.apply, {
		changes: [{ type: 'add', kind: 'log', path: `2027/CAPH/Q18/${q18}`, size: 100, run, details: { duration: 154.2 } }],
	});
	await member.client.mutation(api.runs.apply, {
		changes: [{ type: 'add', kind: 'log', path: `2027/CAPH/Q18/${hoot}`, size: 50, run }],
	});

	const sync = follow(member.client);
	const listed = await sync();
	expect(listed?.runs).toHaveLength(1);
	expect(listed?.runs[0]).toMatchObject({ duration: 154.2 });
	expect(listed?.files.map((file) => file.runId)).toEqual([listed?.runs[0]?.id, listed?.runs[0]?.id]);
	await expect(follow(outsider.client)()).resolves.toBeNull();

	await admin.client.mutation(api.runs.apply, {
		changes: [
			{ type: 'remove', file: { path: `2027/CAPH/Q18/${q18}` } },
			{ type: 'remove', file: { path: `2027/CAPH/Q18/${hoot}` } },
		],
	});
	// Devices that synced the run learn it's gone
	await expect(sync()).resolves.toEqual({ runs: [], files: [] });
});

test('syncing everything includes runs and files from before changes were tracked', async () => {
	const { t, admin, teamId } = await setupTeam();
	await t.run(async (ctx) => {
		const runId = await ctx.db.insert('runs', { teamId, key: 'q17' });
		await ctx.db.insert('runFiles', { teamId, runId, kind: 'log', path: '2027/CAPH/Q17/a.wpilog', changedAt: 0 });
	});
	const sync = follow(admin.client);
	expect((await sync())?.files.map((file) => file.path)).toEqual(['2027/CAPH/Q17/a.wpilog']);

	await admin.client.mutation(api.runs.apply, {
		changes: [{ type: 'add', kind: 'log', path: `2027/CAPH/Q18/${q18}`, size: 100, run: { key: 'q18' } }],
	});
	expect((await sync())?.files.map((file) => file.path).toSorted()).toEqual([
		'2027/CAPH/Q17/a.wpilog',
		`2027/CAPH/Q18/${q18}`,
	]);
});

test('only listings started well after a file changed count it missing, and moving it back finds it', async () => {
	vi.useFakeTimers({ now: Date.parse('2027-03-14T00:00:00Z') });
	const { admin } = await setupTeam();
	const path = `2027/CAPH/Q18/stands.mp4`;
	await admin.client.mutation(api.runs.apply, {
		changes: [{ type: 'add', kind: 'video', path, size: 10, run: { key: 'q18' }, camera: 'Stands', offset: -3.42 }],
	});
	const sync = follow(admin.client);
	const missing = async () => (await sync())?.files[0]?.missing;

	// A listing that started just before the upload doesn't know about it yet
	await admin.client.mutation(api.runs.apply, { changes: [{ type: 'missing', path, listedAt: Date.now() }] });
	await expect(missing()).resolves.toBeUndefined();

	vi.setSystemTime(Date.now() + 60 * 60 * 1000);
	await admin.client.mutation(api.runs.apply, { changes: [{ type: 'missing', path, listedAt: Date.now() }] });
	await expect(missing()).resolves.toBe(true);

	// Someone moved it in the provider's console, Studio found it at its new path
	await admin.client.mutation(api.runs.apply, {
		changes: [{ type: 'move', from: path, to: `2027/CAPH/Q19/stands.mp4`, run: { key: 'q19' } }],
	});
	const listed = await sync();
	expect(listed?.files).toMatchObject([{ path: '2027/CAPH/Q19/stands.mp4', camera: 'Stands', offset: -3.42 }]);
	expect(listed?.files[0]?.missing).toBeUndefined();
	expect(listed?.runs.map((run) => run.key)).toEqual(['q19']);
});

async function sha256(text: string) {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

test('the API key works once it is in storage, until removing a member replaces it', async () => {
	const { t, admin, member, memberId } = await setupTeam();
	const request = (key: string, body?: unknown, list = '/v1/runs') =>
		t.fetch(body === undefined ? list : '/v1/changes', {
			method: body === undefined ? 'GET' : 'POST',
			headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
			body: body === undefined ? undefined : JSON.stringify(body),
		});

	await expect(member.client.query(api.apiKeys.needed)).resolves.toBe(true);
	const first = await member.client.mutation(api.apiKeys.propose, { hash: await sha256('first') });
	await expect(admin.client.mutation(api.apiKeys.propose, { hash: await sha256('other') })).rejects.toThrow(
		'Another device',
	);
	expect((await request('first')).status).toBe(401);
	await member.client.mutation(api.apiKeys.confirm, { id: first });
	await expect(member.client.query(api.apiKeys.needed)).resolves.toBe(false);

	const added = await request('first', {
		changes: [{ type: 'add', kind: 'video', path: '2027/CAPH/Q18/stands.mp4', size: 10, camera: 'Stands' }],
	});
	expect(added.status).toBe(200);
	const refused = await request('first', {
		changes: [{ type: 'update', file: { path: '2027/CAPH/Q18/stands.mp4' }, confidence: 0.9 }],
	});
	expect(refused.status).toBe(400);
	expect(await refused.json()).toMatchObject({ message: expect.stringContaining('confidence') });
	expect(await (await request('first')).json()).toMatchObject({ files: [{ camera: 'Stands' }], nextCursor: null });

	await admin.client.mutation(api.teams.removeMember, { membershipId: memberId });
	await expect(admin.client.query(api.apiKeys.needed)).resolves.toBe(true);
	// Read-only storage may never accept a replacement.
	const second = await admin.client.mutation(api.apiKeys.propose, { hash: await sha256('second') });
	expect((await request('first')).status).toBe(401);
	await admin.client.mutation(api.apiKeys.confirm, { id: second });
	expect((await request('first')).status).toBe(401);
	expect((await request('second')).status).toBe(200);
});

test('replacing credentials revokes active and pending keys even without a writable bucket', async () => {
	const { t, admin } = await setupTeam();
	const key = await admin.client.mutation(api.apiKeys.propose, { hash: await sha256('old') });
	await admin.client.mutation(api.apiKeys.confirm, { id: key });
	const pending = await admin.client.mutation(api.apiKeys.propose, { hash: await sha256('pending') });
	await admin.client.mutation(api.storage.save, {
		epoch: 0,
		stored: { connection: JSON.stringify({ restriction: 'read-only' }) },
	});
	const response = await t.fetch('/v1/runs', { headers: { Authorization: 'Bearer old' } });
	expect(response.status).toBe(401);
	await expect(admin.client.mutation(api.apiKeys.confirm, { id: pending })).rejects.toThrow('changed');
	await expect(admin.client.query(api.apiKeys.needed)).resolves.toBe(true);
});

test('the API lists files a page at a time, with the runs they are in', async () => {
	const { t, admin } = await setupTeam();
	const key = await admin.client.mutation(api.apiKeys.propose, { hash: await sha256('key') });
	await admin.client.mutation(api.apiKeys.confirm, { id: key });
	const list = async (query: string) => t.fetch(`/v1/runs${query}`, { headers: { Authorization: 'Bearer key' } });
	const paths = ['2027/CAPH/Q17/a.wpilog', '2027/CAPH/Q18/b.wpilog', '2027/CAPH/Q18/c.mp4'];
	await admin.client.mutation(api.runs.apply, {
		changes: paths.map((path) => ({
			type: 'add' as const,
			kind: path.endsWith('.mp4') ? ('video' as const) : ('log' as const),
			path,
			size: 1,
			run: { key: path.split('/').slice(0, 3).join('/') },
		})),
	});

	const first = await (await list('?limit=2')).json();
	expect(first.files.map((file: { path: string }) => file.path)).toEqual(paths.slice(0, 2));
	expect(first.runs.map((run: { key: string }) => run.key)).toEqual(['2027/CAPH/Q17', '2027/CAPH/Q18']);
	const second = await (await list(`?limit=2&cursor=${encodeURIComponent(first.nextCursor)}`)).json();
	// Q18 has files on both pages, so it's on both
	expect(second).toMatchObject({ files: [{ path: paths[2] }], runs: [{ key: '2027/CAPH/Q18' }], nextCursor: null });

	expect((await list('?limit=501')).status).toBe(400);
	expect((await list('?cursor=nope')).status).toBe(400);
});

test('pages of files by path come as whole runs, and runs load by ID', async () => {
	const { admin, outsider } = await setupTeam();
	await admin.client.mutation(api.runs.apply, {
		changes: [
			{ type: 'add', kind: 'log', path: '2025/CAPH/Q1/a.wpilog', size: 1, run: { key: 'old' } },
			// A run whose files are on both sides of where recent runs start
			{ type: 'add', kind: 'log', path: '2025/CAPH/Q2/b.wpilog', size: 1, run: { key: 'split' } },
			{ type: 'add', kind: 'video', path: '2026/CAPH/Q2/c.mp4', size: 1, run: { key: 'split' } },
			{ type: 'add', kind: 'log', path: '2026/CAPH/Q3/d.wpilog', size: 1, run: { key: 'recent' } },
		],
	});
	const recent = await admin.client.query(api.runs.page, {
		from: '2026/',
		order: 'asc',
		paginationOpts: { numItems: 10, cursor: null },
	});
	expect(recent?.runs.map((run) => run.key).toSorted()).toEqual(['recent', 'split']);
	// Its run comes with every file, including the one before 2026
	expect(recent?.files.map((file) => file.path).toSorted()).toEqual([
		'2025/CAPH/Q2/b.wpilog',
		'2026/CAPH/Q2/c.mp4',
		'2026/CAPH/Q3/d.wpilog',
	]);

	const older = await admin.client.query(api.runs.page, {
		to: '2026/',
		order: 'desc',
		paginationOpts: { numItems: 1, cursor: null },
	});
	expect(older).toMatchObject({ runs: [{ key: 'split' }], isDone: false });

	const old = recent?.runs.find((run) => run.key === 'split')?.id;
	await expect(admin.client.query(api.runs.get, { runs: [old!, 'not-an-id'] })).resolves.toMatchObject({
		runs: [{ key: 'split' }],
	});
	await expect(outsider.client.query(api.runs.get, { runs: [old!] })).resolves.toBeNull();
});

test.each(['2027/test.xyz', '2027/test.wpilog.zst'])('only a full listing can mark %s missing', async (path) => {
	vi.useFakeTimers({ now: Date.parse('2027-03-14T00:00:00Z') });
	const { admin } = await setupTeam();
	await admin.client.mutation(api.runs.apply, {
		changes: [{ type: 'add', kind: 'log', path, size: 1, run: { key: 'test' } }],
	});
	const sync = follow(admin.client);
	vi.setSystemTime(Date.now() + 60 * 60 * 1000);
	const listedAt = Date.now();
	await admin.client.mutation(api.runs.apply, { changes: [{ type: 'missing', path, listedAt }] });
	expect((await sync())?.files[0]?.missing).toBeUndefined();
	await admin.client.mutation(api.runs.apply, { changes: [{ type: 'missing', path, listedAt, fullListing: true }] });
	expect((await sync())?.files[0]?.missing).toBe(true);
});

test('a replacement keeps the file and run IDs and an older listing cannot undo it', async () => {
	vi.useFakeTimers({ now: Date.parse('2027-03-14T00:00:00Z') });
	const { admin } = await setupTeam();
	const path = `2027/CAPH/Q18/${q18}`;
	await admin.client.mutation(api.runs.apply, {
		changes: [{ type: 'add', kind: 'log', path, size: 100, run: { key: 'q18' } }],
	});
	const sync = follow(admin.client);
	const before = (await sync())!.files[0]!;
	const refresh = (listedAt: number, size: number) =>
		admin.client.mutation(api.runs.apply, { changes: [{ type: 'found', path, observation: { size, listedAt } }] });
	vi.setSystemTime(Date.now() + 10_000);
	await refresh(Date.now() - 1000, 125);
	await refresh(Date.now() - 2000, 110);
	expect((await sync())?.files).toMatchObject([{ id: before.id, runId: before.runId, path, size: 125 }]);
	vi.setSystemTime(Date.now() + 10_000);
	await refresh(Date.now() - 1000, 80);
	expect((await sync())?.files).toMatchObject([{ id: before.id, size: 80 }]);
});

test('agent results infer custom recording metadata and compare instants across offsets', async () => {
	const { t, admin, teamId } = await setupTeam();
	await admin.client.mutation(api.runs.apply, {
		changes: [
			{ type: 'add', kind: 'log', path: 'archive/WPILIB_20270313_231204_CAPH_Q18.custom', run: { key: 'Q18' } },
			{
				type: 'add',
				kind: 'log',
				path: 'other.wpilog',
				run: { key: 'later' },
				details: { start: '2027-03-13T16:15:00-07:00' },
			},
		],
	});
	const { runs } = await t.query(internal.runs.agentList, { teamId, limit: 10, cursor: null });
	expect(runs).toMatchObject([
		{ start: '2027-03-13T16:15:00-07:00' },
		{ match: 'Q18', event: 'CAPH', kind: 'qualification', start: '2027-03-13T23:12:04.000Z' },
	]);
});

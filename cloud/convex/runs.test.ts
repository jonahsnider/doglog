import { registerCore, sessionIdentity } from '@convex-dev/auth/test';
import { convexTest, type TestConvex } from 'convex-test';
import { afterEach, expect, test, vi } from 'vite-plus/test';
import { api, components } from './_generated/api';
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
	const admin = await signIn(t);
	const member = await signIn(t);
	const outsider = await signIn(t);
	const teamId = await admin.client.mutation(api.teams.create, { name: 'Robodogs' });
	const memberId = await t.run(async (ctx) => {
		await ctx.db.insert('storageConnections', {
			teamId,
			keyVersion: 1,
			iv: new ArrayBuffer(12),
			ciphertext: new ArrayBuffer(8),
		});
		return ctx.db.insert('memberships', { userId: member.userId, teamId, role: 'member' });
	});
	return { t, admin, member, memberId, outsider };
}

const q18 = 'WPILIB_20270313_231204_CAPH_Q18.wpilog';
const hoot = 'CAPH_Q18_rio_2027-03-13_23-12-04.hoot';

test('devices adding files to a run by its key make one run, which goes with its last file', async () => {
	const { admin, member, outsider } = await setupTeam();
	const run = { key: '2027/CAPH/Q18|CAPH Q18' };
	await admin.client.mutation(api.runs.apply, {
		changes: [{ type: 'add', kind: 'log', path: `2027/CAPH/Q18/${q18}`, size: 100, run, details: { duration: 154.2 } }],
	});
	await member.client.mutation(api.runs.apply, {
		changes: [{ type: 'add', kind: 'log', path: `2027/CAPH/Q18/${hoot}`, size: 50, run }],
	});

	const listed = await member.client.query(api.runs.list);
	expect(listed?.runs).toHaveLength(1);
	expect(listed?.runs[0]).toMatchObject({ duration: 154.2 });
	expect(listed?.files.map((file) => file.runId)).toEqual([listed?.runs[0]?.id, listed?.runs[0]?.id]);
	await expect(outsider.client.query(api.runs.list)).resolves.toBeNull();

	await admin.client.mutation(api.runs.apply, {
		changes: [
			{ type: 'remove', file: { path: `2027/CAPH/Q18/${q18}` } },
			{ type: 'remove', file: { path: `2027/CAPH/Q18/${hoot}` } },
		],
	});
	await expect(member.client.query(api.runs.list)).resolves.toEqual({ runs: [], files: [] });
});

test('only listings started well after a file changed count it missing, and moving it back finds it', async () => {
	vi.useFakeTimers({ now: Date.parse('2027-03-14T00:00:00Z') });
	const { admin } = await setupTeam();
	const path = `2027/CAPH/Q18/stands.mp4`;
	await admin.client.mutation(api.runs.apply, {
		changes: [{ type: 'add', kind: 'video', path, size: 10, run: { key: 'q18' }, camera: 'Stands', offset: -3.42 }],
	});
	const missing = async () => (await admin.client.query(api.runs.list))?.files[0]?.missing;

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
	const listed = await admin.client.query(api.runs.list);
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
	const request = (key: string, body?: unknown) =>
		t.fetch(body === undefined ? '/api/v1/runs' : '/api/v1/changes', {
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
	expect(await (await request('first')).json()).toMatchObject({ files: [{ camera: 'Stands' }] });

	await admin.client.mutation(api.teams.removeMember, { membershipId: memberId });
	await expect(admin.client.query(api.apiKeys.needed)).resolves.toBe(true);
	// The old key works until the new one is in storage
	const second = await admin.client.mutation(api.apiKeys.propose, { hash: await sha256('second') });
	expect((await request('first')).status).toBe(200);
	await admin.client.mutation(api.apiKeys.confirm, { id: second });
	expect((await request('first')).status).toBe(401);
	expect((await request('second')).status).toBe(200);
});

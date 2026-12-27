import { registerCore, sessionIdentity } from '@convex-dev/auth/test';
import { convexTest, type TestConvex } from 'convex-test';
import { afterEach, expect, test, vi } from 'vite-plus/test';
import { api, components, internal } from './_generated/api';
import schema from './schema';

const modules = import.meta.glob('./**/*.ts');

afterEach(() => {
	vi.unstubAllEnvs();
	vi.useRealTimers();
});
const bytes = (length: number, fill = 7) => new Uint8Array(length).fill(fill).buffer;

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
	vi.useFakeTimers();
	vi.stubEnv('DASHBOARD_SYNC_SECRET', 'test key');
	vi.stubEnv('DASHBOARD_SYNC_URL', 'https://worker.example.test');
	vi.stubEnv('CONVEX_SITE_URL', 'https://cloud.example.test');
	vi.stubEnv('CONVEX_CLOUD_URL', 'https://convex.example.test');
	const t = convexTest(schema, modules);
	registerCore(t);
	const admin = await signIn(t);
	const member = await signIn(t);
	const outsider = await signIn(t);
	const teamId = await admin.client.mutation(api.teams.create, { name: 'Robodogs' });
	const memberId = await t.run((ctx) =>
		ctx.db.insert('memberships', { userId: member.userId, teamId, role: 'member' }),
	);
	const adminId = (await t.run((ctx) =>
		ctx.db
			.query('memberships')
			.withIndex('by_user', (q) => q.eq('userId', admin.userId))
			.unique(),
	))!._id;
	const linkId = await t.run((ctx) => ctx.db.insert('robotLinks', { teamId, robotId: 'robot', name: 'Robot' }));
	const provider = { peer: 'provider', membershipId: adminId, version: 1, epoch: 0, linkId };
	const viewer = { peer: 'viewer', membershipId: memberId, version: 1, epoch: 0 };
	const source = admin.client;
	const target = member.client;
	await source.mutation(api.relay.heartbeat, provider);
	await target.mutation(api.relay.heartbeat, viewer);
	const request = { peer: viewer.peer, provider: provider.peer, session: 'session', linkId };
	const id = await target.mutation(api.relay.request, request);
	const from = { id, peer: provider.peer };
	const to = { id, peer: viewer.peer };
	async function direct() {
		await source.mutation(api.relay.update, { ...from, accept: true });
		await target.mutation(api.relay.update, { ...to, offer: bytes(4) });
		await source.mutation(api.relay.update, { ...from, answer: bytes(5) });
	}
	return { t, source, target, outsider, provider, viewer, linkId, request, from, to, teamId, direct };
}

test('TURN requires a direct answer from the provider', async () => {
	const { source, target, from, to } = await setupTeam();
	await source.mutation(api.relay.update, { ...from, accept: true });
	await target.mutation(api.relay.update, { ...to, offer: bytes(4) });
	await expect(target.mutation(api.relay.update, { ...to, turn: true })).rejects.toThrow();
	await expect(target.mutation(api.relay.turnTicket, to)).rejects.toThrow();
});
test('only participants can signal in order and TURN tickets are single use', async () => {
	const { t, source, target, outsider, from, to, direct, viewer } = await setupTeam();
	await expect(target.mutation(api.relay.update, { ...to, offer: bytes(4) })).rejects.toThrow();
	await expect(target.mutation(api.relay.update, { ...from, accept: true })).rejects.toThrow();
	await expect(outsider.client.mutation(api.relay.close, to)).rejects.toThrow();
	await direct();
	await expect(target.mutation(api.relay.turnTicket, to)).rejects.toThrow();
	await target.mutation(api.relay.update, { ...to, turn: true });
	const rows = await target.query(api.relay.connections, { peer: to.peer, membershipId: viewer.membershipId });
	expect(rows[0]?.turn).toBe(true);
	expect(rows[0]?.offer).toBeUndefined();
	expect(rows[0]?.answer).toBeUndefined();
	await expect(source.mutation(api.relay.turnTicket, to)).rejects.toThrow();
	const { ticket } = await source.mutation(api.relay.turnTicket, from);
	await expect(t.mutation(internal.relay.redeem, { ticket })).resolves.toBe(true);
	await expect(t.mutation(internal.relay.redeem, { ticket })).resolves.toBe(false);
	const second = await target.mutation(api.relay.turnTicket, to);
	vi.advanceTimersByTime(16000);
	await expect(t.mutation(internal.relay.redeem, { ticket: second.ticket })).resolves.toBe(false);
});

test('a viewer can provide another stream and fail over without counting the view twice', async () => {
	const { t, source, target, provider, viewer, linkId, to, request, direct, teamId } = await setupTeam();
	const other = await t.run((ctx) => ctx.db.insert('robotLinks', { teamId, robotId: 'second', name: 'Other' }));
	await target.mutation(api.relay.heartbeat, { ...viewer, linkId: other });
	await source.mutation(api.relay.request, {
		...request,
		linkId: other,
		peer: provider.peer,
		provider: viewer.peer,
		session: 'other',
	});
	await direct();
	await target.mutation(api.relay.update, { ...to, connected: true });
	const directory = () => target.query(api.relay.directory, { membershipId: viewer.membershipId });
	expect((await directory()).find((r) => r.id === linkId)).toMatchObject({
		enabled: true,
		providers: [{ load: 1 }],
		viewers: ['Unnamed account'],
	});
	await source.mutation(api.relay.heartbeat, { ...provider, linkId: undefined });
	expect(
		await target.query(api.relay.connections, { membershipId: viewer.membershipId, peer: viewer.peer }),
	).toHaveLength(1);
	await source.mutation(api.relay.heartbeat, { ...provider, peer: 'backup' });
	const id = await target.mutation(api.relay.request, { ...request, provider: 'backup' });
	await source.mutation(api.relay.update, { id, peer: 'backup', accept: true });
	await target.mutation(api.relay.update, { id, peer: viewer.peer, offer: bytes(5) });
	await source.mutation(api.relay.update, { id, peer: 'backup', answer: bytes(5) });
	await target.mutation(api.relay.update, { id, peer: viewer.peer, connected: true });
	expect(await t.run((ctx) => ctx.db.query('relayTotals').unique())).toMatchObject({ views: 1 });
});

test.each(['membership', 'epoch', 'transfer', 'disabled', 'expired', 'leave'] as const)(
	'%s invalidates negotiations and outstanding credentials',
	async (reason) => {
		const { t, source, target, teamId, linkId, viewer, provider, to, direct } = await setupTeam();
		await direct();
		await target.mutation(api.relay.update, { ...to, turn: true });
		const { ticket } = await target.mutation(api.relay.turnTicket, to);
		switch (reason) {
			case 'membership':
				await t.run((ctx) => ctx.db.delete('memberships', provider.membershipId));
				break;
			case 'epoch':
				await t.run((ctx) => ctx.db.patch('teams', teamId, { epoch: 1 }));
				break;
			case 'transfer':
				await t.run(async (ctx) => {
					await ctx.db.delete('robotLinks', linkId);
					await ctx.db.insert('robotLinks', { teamId, robotId: 'robot', name: 'Robot' });
				});
				break;
			case 'disabled':
				await target.mutation(api.relay.setEnabled, { linkId, enabled: false });
				await target.mutation(api.relay.setEnabled, { linkId, enabled: true });
				break;
			case 'expired':
				vi.setSystemTime(Date.now() + 31000);
				await source.mutation(api.relay.heartbeat, provider);
				await target.mutation(api.relay.heartbeat, viewer);
				break;
			case 'leave':
				await source.mutation(api.relay.leave, { peer: provider.peer });
				break;
		}
		expect(await target.query(api.relay.connections, { peer: viewer.peer, membershipId: viewer.membershipId })).toEqual(
			[],
		);
		await expect(target.mutation(api.relay.turnTicket, to)).rejects.toThrow();
		await expect(t.mutation(internal.relay.redeem, { ticket })).resolves.toBe(false);
	},
);

test('renewing TURN invalidates unused tickets and keeps a single view', async () => {
	const { t, source, target, from, to, direct, viewer } = await setupTeam();
	await direct();
	await target.mutation(api.relay.update, { ...to, turn: true });
	const { ticket } = await source.mutation(api.relay.turnTicket, from);
	await target.mutation(api.relay.update, { ...to, offer: bytes(5) });
	await source.mutation(api.relay.update, { ...from, answer: bytes(5) });
	await target.mutation(api.relay.update, { ...to, connected: true });
	await target.mutation(api.relay.update, { ...to, turn: true });
	expect(await t.mutation(internal.relay.redeem, { ticket })).toBe(false);
	const rows = await target.query(api.relay.connections, { membershipId: viewer.membershipId, peer: to.peer });
	expect(rows[0]).toMatchObject({ accepted: true, turn: true, connected: false });
	expect(rows[0]?.offer).toBeUndefined();
	expect(rows[0]?.answer).toBeUndefined();
	const fresh = await source.mutation(api.relay.turnTicket, from);
	expect(
		(await t.fetch('/relay/redeem', { method: 'POST', headers: { Authorization: 'Bearer ' + fresh.ticket } })).status,
	).toBe(204);
	await target.mutation(api.relay.update, { ...to, offer: bytes(6) });
	await source.mutation(api.relay.update, { ...from, answer: bytes(6) });
	await target.mutation(api.relay.update, { ...to, connected: true });
	expect(await t.run((ctx) => ctx.db.query('relayTotals').unique())).toMatchObject({ views: 1 });
});

test('another team cannot advertise, discover or join a robot even with its link and peer IDs', async () => {
	const { outsider, linkId, viewer, request, target, provider } = await setupTeam();
	const client = outsider.client;
	await client.mutation(api.teams.create, { name: 'Other' });
	const membershipId = (await client.query(api.teams.getMine))!.membershipId;
	const other = { ...viewer, peer: 'other', membershipId };
	await client.mutation(api.relay.heartbeat, other);
	await expect(client.mutation(api.relay.heartbeat, { ...other, linkId })).rejects.toThrow();
	await expect(client.mutation(api.relay.setEnabled, { linkId, enabled: false })).rejects.toThrow();
	expect(await client.query(api.relay.directory, { membershipId: viewer.membershipId })).toEqual([]);
	await expect(client.mutation(api.relay.request, { ...request, peer: 'other' })).rejects.toThrow();
	await expect(target.mutation(api.relay.heartbeat, { ...viewer, peer: provider.peer })).rejects.toThrow();
	await target.mutation(api.relay.heartbeat, { ...viewer, version: 2 });
	await expect(target.mutation(api.relay.request, request)).rejects.toThrow();
});

test('refresh extends a peer lease and expiry removes abandoned signaling', async () => {
	const { t, source, provider } = await setupTeam();
	await vi.advanceTimersByTimeAsync(20000);
	await source.mutation(api.relay.heartbeat, provider);
	await vi.advanceTimersByTimeAsync(11000);
	await t.finishInProgressScheduledFunctions();
	expect(await t.run((ctx) => ctx.db.query('relayConnections').collect())).toEqual([]);
	expect(await t.run((ctx) => ctx.db.query('relayPeers').collect())).toMatchObject([{ peer: provider.peer }]);
	await vi.advanceTimersByTimeAsync(20000);
	await t.finishInProgressScheduledFunctions();
	expect(await t.run((ctx) => ctx.db.query('relayPeers').collect())).toEqual([]);
});

test('a member can register Systemcore and its token can only provide for that link', async () => {
	const { t, source, target, linkId, viewer, request, teamId } = await setupTeam();
	const token = 'a'.repeat(64);
	const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))), (b) =>
		b.toString(16).padStart(2, '0'),
	).join('');
	const settings = { linkId, epoch: 0, hash, relaySettings: bytes(310) };
	await target.mutation(api.teams.registerSystemcore, settings);
	const peer = 'systemcore:' + crypto.randomUUID();
	const grant = { linkId, token };
	expect(await t.query(api.relay.systemcoreAccess, grant)).toMatchObject({ teamId, relay: bytes(310) });
	await expect(
		t.mutation(api.relay.systemcoreHeartbeat, { ...grant, peer, token: 'b'.repeat(64), advertise: true }),
	).rejects.toThrow();
	await t.mutation(api.relay.systemcoreHeartbeat, { ...grant, peer, advertise: true });
	const robots = await target.query(api.relay.directory, { membershipId: viewer.membershipId });
	expect(robots[0]?.providers).toContainEqual({ id: peer, name: 'Systemcore', load: 0, version: 1 });
	const id = await target.mutation(api.relay.request, { ...request, provider: peer });
	await expect(t.mutation(api.relay.update, { id, peer, accept: true })).rejects.toThrow();
	await t.mutation(api.relay.update, { id, peer, token, accept: true });
	await target.mutation(api.relay.update, { id, peer: viewer.peer, offer: bytes(4) });
	await t.mutation(api.relay.update, { id, peer, token, answer: bytes(4) });
	await target.mutation(api.relay.update, { id, peer: viewer.peer, turn: true });
	const ticket = await t.mutation(api.relay.turnTicket, { peer, id, token });
	expect(await t.mutation(internal.relay.redeem, { ticket: ticket.ticket })).toBe(true);
	await source.mutation(api.relay.setEnabled, { linkId, enabled: false });
	expect(await t.query(api.relay.systemcoreAccess, grant)).toMatchObject({ enabled: false });
	expect(await target.query(api.relay.connections, { membershipId: viewer.membershipId, peer: viewer.peer })).toEqual(
		[],
	);
	await source.mutation(api.relay.setEnabled, { linkId, enabled: true });
	await t.mutation(api.relay.systemcoreHeartbeat, { ...grant, peer, advertise: true });
	await t.run((ctx) => ctx.db.patch('teams', teamId, { epoch: 1 }));
	await target.mutation(api.teams.registerSystemcore, { ...settings, epoch: 1 });
	await t.mutation(api.relay.systemcoreHeartbeat, { ...grant, peer, advertise: true });
	expect(
		(await target.query(api.relay.directory, { membershipId: viewer.membershipId }))[0]?.providers.some(
			(p) => p.id === peer,
		),
	).toBe(true);
});

test('only admins approve uploads, and changing storage or reinstalling requires fresh approval', async () => {
	const { source, target, linkId } = await setupTeam();
	const hash = 'a'.repeat(64);
	const installation = { linkId, epoch: 0, hash, relaySettings: bytes(320) };
	const options = { linkId, epoch: 0, hash, uploads: bytes(310), stored: { connection: '{"bucket":"first"}' } };
	await source.mutation(api.storage.save, { epoch: 0, stored: { connection: '{"bucket":"first"}' } });
	await target.mutation(api.teams.registerSystemcore, installation);
	await expect(target.mutation(api.teams.setSystemcoreUploads, options)).rejects.toThrow();
	await source.mutation(api.teams.setSystemcoreUploads, options);
	await target.mutation(api.teams.registerSystemcore, installation);
	expect(await target.query(api.teams.systemcores)).toEqual([{ id: linkId, uploads: true }]);
	await source.mutation(api.storage.save, { epoch: 0, stored: { connection: '{"bucket":"second"}' } });
	expect(await source.query(api.teams.systemcores)).toEqual([{ id: linkId, hash, uploads: false }]);
	await expect(source.mutation(api.teams.setSystemcoreUploads, options)).rejects.toThrow('Team storage changed');
	options.stored = { connection: '{"bucket":"second"}' };
	await source.mutation(api.teams.setSystemcoreUploads, options);
	await target.mutation(api.teams.registerSystemcore, { ...installation, hash: 'b'.repeat(64) });
	await expect(source.mutation(api.teams.setSystemcoreUploads, options)).rejects.toThrow();
	expect(await target.query(api.teams.systemcores)).toEqual([{ id: linkId, uploads: false }]);
});

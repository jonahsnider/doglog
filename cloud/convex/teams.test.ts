import { PostHog } from '@posthog/convex';
import { registerCore, sessionIdentity } from '@convex-dev/auth/test';
import mcpSchema from '../node_modules/@convex-dev/mcp/src/component/schema.ts';
import { convexTest, type TestConvex } from 'convex-test';
import { afterEach, expect, test, vi } from 'vite-plus/test';
import { receiptTtl, ticketTtl } from '../worker/dashboard-sync/protocol';
import { signToken, verifyToken } from '../worker/dashboard-sync/tokens';
import { api, components, internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import schema from './schema';

const modules = import.meta.glob('./**/*.ts');

afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

const syncUrl = 'https://sync.example.test';
const syncSecret = 'test secret';

function setup() {
	vi.stubEnv('CONVEX_CLOUD_URL', 'https://convex.example.test');
	vi.stubEnv('DASHBOARD_SYNC_URL', syncUrl);
	vi.stubEnv('DASHBOARD_SYNC_SECRET', syncSecret);
	const t = convexTest(schema, modules);
	registerCore(t);
	// Without the component's own `register`, whose source doesn't type-check from here. Members' agent connections are
	// read and revoked as they leave, which doesn't reach the component's rate limiter.
	t.registerComponent('mcp', mcpSchema, import.meta.glob('../node_modules/@convex-dev/mcp/src/component/**/*.ts'));
	return t;
}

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

test('preferred units belong to the account and edits merge across sessions', async () => {
	const t = setup();
	const { client, userId } = await signIn(t);
	const { client: other } = await signIn(t);
	await client.mutation(api.users.setUnits, { userId, key: 'angle', value: 'deg' });
	await client.mutation(api.users.setUnits, { userId, key: 'temperature', value: '°F' });
	await expect(other.mutation(api.users.setUnits, { userId, key: 'angle', value: 'rad' })).rejects.toThrow('Sign in');
	expect((await other.query(api.users.getCurrent))?.units).toEqual({});
	expect((await client.query(api.users.getCurrent))?.units).toEqual({ angle: 'deg', temperature: '°F' });
	await client.mutation(api.users.setUnits, { userId, key: 'angle', value: null });
	expect((await client.query(api.users.getCurrent))?.units).toEqual({ temperature: '°F' });
	await expect(client.mutation(api.users.setUnits, { userId, key: 'angle', value: 'ft' })).rejects.toThrow();
});

test('team profiles include the configured number and clear both fields on deletion', async () => {
	const t = setup();
	const { client, userId } = await signIn(t);
	const identify = vi.spyOn(PostHog.prototype, 'groupIdentify').mockResolvedValue(undefined);
	try {
		const teamId = await client.mutation(api.teams.create, { name: '  Robodogs  ' });
		await client.mutation(api.teams.updateDefaults, { teamNumber: 581 });
		await client.mutation(api.teams.updateDefaults, { teamNumber: null });
		await client.mutation(api.teams.updateDefaults, { teamNumber: 9581 });
		await client.mutation(api.teams.remove, { teamId });
		const group = { groupType: 'team', groupKey: teamId, distinctId: userId };
		expect(identify.mock.calls.map(([, args]) => args)).toEqual([
			{ ...group, properties: { name: 'Robodogs', team_number: null } },
			{ ...group, properties: { name: 'Robodogs', team_number: 581 } },
			{ ...group, properties: { name: 'Robodogs', team_number: null } },
			{ ...group, properties: { name: 'Robodogs', team_number: 9581 } },
			{ ...group, properties: { name: null, team_number: null } },
		]);
	} finally {
		identify.mockRestore();
	}
});

test('team creation requires a signed-in account', async () => {
	const t = setup();
	await expect(t.query(api.users.getCurrent)).resolves.toBeNull();
	await expect(t.query(api.teams.getMine)).resolves.toBeNull();
	await expect(t.mutation(api.teams.create, { name: 'Robodogs' })).rejects.toThrow('Sign in to create a team.');
});

test('simultaneous creates leave the account as admin of just one team', async () => {
	const { client, userId } = await signIn(setup());
	await expect(client.query(api.users.getCurrent)).resolves.toEqual({ id: userId, displayName: null, units: {} });
	const attempts = ['Robodogs', 'Space Dogs'].map(async (name) => ({
		id: await client.mutation(api.teams.create, { name }),
		name,
		membershipId: expect.any(String),
		role: 'admin',
		memberCount: 1,
		defaults: { teamNumber: null },
		epoch: 0,
		secretCheck: null,
		canDelete: true,
		canLeave: false,
	}));
	const outcomes = await Promise.allSettled(attempts);
	const created = outcomes.flatMap((outcome) => (outcome.status === 'fulfilled' ? [outcome.value] : []));
	expect(created).toHaveLength(1);
	await expect(client.query(api.teams.getMine)).resolves.toEqual(created[0]);
});

test('team lookup is scoped to the signed-in account', async () => {
	const t = setup();
	const { client: alice } = await signIn(t);
	const { client: bob } = await signIn(t);
	const aliceTeam = await alice.mutation(api.teams.create, { name: 'Robodogs' });
	await expect(bob.query(api.teams.getMine)).resolves.toBeNull();
	const bobTeam = await bob.mutation(api.teams.create, { name: 'Space Dogs' });
	await expect(alice.query(api.teams.getMine)).resolves.toEqual({
		id: aliceTeam,
		name: 'Robodogs',
		membershipId: expect.any(String),
		role: 'admin',
		memberCount: 1,
		defaults: { teamNumber: null },
		epoch: 0,
		secretCheck: null,
		canDelete: true,
		canLeave: false,
	});
	await expect(bob.query(api.teams.getMine)).resolves.toEqual({
		id: bobTeam,
		name: 'Space Dogs',
		membershipId: expect.any(String),
		role: 'admin',
		memberCount: 1,
		defaults: { teamNumber: null },
		epoch: 0,
		secretCheck: null,
		canDelete: true,
		canLeave: false,
	});
});

test('only a solo admin can delete their team and its invite, without deleting their account', async () => {
	const t = setup();
	const { client: admin, userId: adminId } = await signIn(t);
	const { client: member, userId } = await signIn(t);
	const { client: invitee } = await signIn(t);
	const teamId = await admin.mutation(api.teams.create, { name: 'Robodogs' });
	const token = await admin.mutation(api.invites.issue);
	await expect(invitee.mutation(api.teams.remove, { teamId })).rejects.toThrow('only member');

	const membershipId = await t.run((ctx) => ctx.db.insert('memberships', { userId, teamId, role: 'member' }));
	await expect(admin.query(api.teams.getMine)).resolves.toMatchObject({ memberCount: 2, canDelete: false });
	await expect(admin.mutation(api.teams.remove, { teamId })).rejects.toThrow('only member');
	await expect(member.mutation(api.teams.remove, { teamId })).rejects.toThrow('only member');
	await expect(t.mutation(api.users.remove)).rejects.toThrow('Sign in');
	await expect(member.mutation(api.users.remove)).rejects.toThrow('while on a team');
	await expect(member.query(api.teams.getMine)).resolves.toMatchObject({ id: teamId });

	await t.run((ctx) => ctx.db.delete('memberships', membershipId));
	await admin.mutation(api.teams.remove, { teamId });
	await expect(admin.query(api.teams.getMine)).resolves.toBeNull();
	await expect(admin.query(api.users.getCurrent)).resolves.toEqual({ id: adminId, displayName: null, units: {} });
	await expect(invitee.mutation(api.invites.accept, { token })).rejects.toThrow('no longer valid');
	const newTeamId = await admin.mutation(api.teams.create, { name: 'Space Dogs' });
	await expect(admin.mutation(api.teams.remove, { teamId })).rejects.toThrow('only member');
	await expect(admin.query(api.teams.getMine)).resolves.toMatchObject({ id: newTeamId });
});

test('a reusable invite joins right away until revoked', async () => {
	const t = setup();
	const { client: admin } = await signIn(t);
	const { client: alice } = await signIn(t);
	const { client: bob } = await signIn(t);
	const teamId = await admin.mutation(api.teams.create, { name: 'Robodogs' });
	const token = await admin.mutation(api.invites.issue);
	expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/u);
	await expect(admin.mutation(api.invites.issue)).resolves.toBe(token);
	await expect(t.mutation(api.invites.accept, { token })).rejects.toThrow('Sign in');
	await alice.mutation(api.invites.accept, { token });
	await expect(alice.query(api.teams.getMine)).resolves.toMatchObject({ id: teamId, role: 'member' });
	await expect(alice.mutation(api.invites.accept, { token })).rejects.toThrow('already belong');

	await admin.mutation(api.invites.revoke);
	await expect(admin.query(api.invites.getMine)).resolves.toBeNull();
	await expect(admin.mutation(api.invites.issue)).resolves.not.toBe(token);
	await expect(bob.mutation(api.invites.accept, { token })).rejects.toThrow('no longer valid');
	await expect(bob.query(api.teams.getMine)).resolves.toBeNull();
});

test('links are per admin and losing the role permanently invalidates the link', async () => {
	const t = setup();
	const { client: admin } = await signIn(t);
	const { client: second, userId } = await signIn(t);
	const { client: invitee } = await signIn(t);
	const { client: otherAdmin } = await signIn(t);
	await otherAdmin.mutation(api.teams.create, { name: 'Space Dogs' });
	const teamId = await admin.mutation(api.teams.create, { name: 'Robodogs' });
	const membershipId = await t.run((ctx) => ctx.db.insert('memberships', { userId, teamId, role: 'admin' }));
	const firstToken = await admin.mutation(api.invites.issue);
	const secondToken = await second.mutation(api.invites.issue);
	expect(secondToken).not.toBe(firstToken);
	await expect(t.query(api.invites.preview, { token: secondToken })).resolves.toEqual({ teamName: 'Robodogs' });

	await expect(otherAdmin.mutation(api.teams.demote, { membershipId })).rejects.toThrow('not a member of your team');
	await admin.mutation(api.teams.demote, { membershipId });
	await expect(second.query(api.invites.getMine)).resolves.toBeNull();
	await expect(second.mutation(api.invites.issue)).rejects.toThrow('Only team admins');
	await expect(second.mutation(api.invites.revoke)).rejects.toThrow('Only team admins');
	await expect(second.mutation(api.teams.promote, { membershipId })).rejects.toThrow('Only team admins');
	await expect(otherAdmin.mutation(api.teams.promote, { membershipId })).rejects.toThrow('not a member of your team');
	await expect(second.query(api.teams.getMine)).resolves.toMatchObject({ role: 'member' });
	await admin.mutation(api.teams.promote, { membershipId });
	await expect(second.query(api.teams.getMine)).resolves.toMatchObject({ role: 'admin' });
	await expect(invitee.mutation(api.invites.accept, { token: secondToken })).rejects.toThrow('no longer valid');
	const replacement = await second.mutation(api.invites.issue);
	await admin.mutation(api.teams.promote, { membershipId });
	await expect(second.query(api.invites.getMine)).resolves.toBe(replacement);
	await expect(admin.query(api.invites.getMine)).resolves.toBe(firstToken);
	await invitee.mutation(api.invites.accept, { token: firstToken });
	await expect(invitee.query(api.teams.getMine)).resolves.toMatchObject({ name: 'Robodogs', role: 'member' });
});

test('two admins cannot both step down', async () => {
	const t = setup();
	const { client: first } = await signIn(t);
	const { client: second, userId } = await signIn(t);
	const teamId = await first.mutation(api.teams.create, { name: 'Robodogs' });
	const firstId = (await first.query(api.teams.listMembers))!.members[0]!.id;
	const secondId = await t.run((ctx) => ctx.db.insert('memberships', { userId, teamId, role: 'member' }));

	await expect(first.mutation(api.teams.demote, { membershipId: firstId })).rejects.toThrow('before stepping down');
	await expect(second.mutation(api.teams.demote, { membershipId: firstId })).rejects.toThrow('Only team admins');
	await expect(first.query(api.teams.listMembers)).resolves.toMatchObject({ canDemote: false });
	await first.mutation(api.teams.promote, { membershipId: secondId });
	await expect(first.query(api.teams.listMembers)).resolves.toMatchObject({ canDemote: true });
	const outcomes = await Promise.allSettled([
		first.mutation(api.teams.demote, { membershipId: firstId }),
		second.mutation(api.teams.demote, { membershipId: secondId }),
	]);
	expect(outcomes.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
	const roster = await second.query(api.teams.listMembers);
	expect(roster?.canDemote).toBe(false);
	expect(roster?.members.map(({ role }) => role).sort()).toEqual(['admin', 'member']);
});

test('the roster shows only teammates and promotion applies to the selected membership', async () => {
	const t = setup();
	const { client: admin } = await signIn(t);
	const { client: member, userId } = await signIn(t);
	const { client: outsider } = await signIn(t);
	await expect(t.mutation(api.users.setDisplayName, { displayName: 'Sam Lee' })).rejects.toThrow('Sign in');
	await expect(member.mutation(api.users.setDisplayName, { displayName: '   ' })).rejects.toThrow(
		'Enter a display name',
	);
	await admin.mutation(api.users.setDisplayName, { displayName: 'Sam Lee' });
	await member.mutation(api.users.setDisplayName, { displayName: '  Sam Lee  ' });
	await outsider.mutation(api.users.setDisplayName, { displayName: 'Outsider' });
	await expect(t.query(api.teams.listMembers)).resolves.toBeNull();
	await expect(outsider.query(api.teams.listMembers)).resolves.toBeNull();
	await outsider.mutation(api.teams.create, { name: 'Other team' });
	const teamId = await admin.mutation(api.teams.create, { name: 'Robodogs' });
	const membershipId = await t.run((ctx) => ctx.db.insert('memberships', { userId, teamId, role: 'member' }));
	await expect(member.query(api.teams.listMembers)).resolves.toMatchObject({
		canPromote: false,
		members: [
			{ role: 'admin', displayName: 'Sam Lee', isYou: false },
			{ id: membershipId, role: 'member', displayName: 'Sam Lee', isYou: true },
		],
	});

	const replacement = await t.run(async (ctx) => {
		await ctx.db.delete('memberships', membershipId);
		return ctx.db.insert('memberships', { userId, teamId, role: 'member' });
	});
	await expect(admin.mutation(api.teams.promote, { membershipId })).rejects.toThrow('not a member');
	await admin.mutation(api.teams.promote, { membershipId: replacement });
	await member.mutation(api.users.setDisplayName, { displayName: 'Sam (drive team)' });
	await expect(member.query(api.teams.listMembers)).resolves.toMatchObject({
		canPromote: true,
		members: [
			{ role: 'admin', displayName: 'Sam Lee', isYou: false },
			{ id: replacement, role: 'admin', displayName: 'Sam (drive team)', isYou: true },
		],
	});
});

test('only admins change team defaults, which every member sees', async () => {
	const t = setup();
	const { client: admin } = await signIn(t);
	const { client: member, userId } = await signIn(t);
	const { client: outsider } = await signIn(t);
	const teamId = await admin.mutation(api.teams.create, { name: 'Robodogs' });
	await t.run((ctx) => ctx.db.insert('memberships', { userId, teamId, role: 'member' }));

	await expect(member.mutation(api.teams.updateDefaults, { teamNumber: 9581 })).rejects.toThrow('Only team admins');
	await expect(outsider.mutation(api.teams.updateDefaults, { teamNumber: 9581 })).rejects.toThrow('Only team admins');
	for (const teamNumber of [0, 100_000, 58.1]) {
		await expect(admin.mutation(api.teams.updateDefaults, { teamNumber })).rejects.toThrow('Enter a team number');
	}
	await admin.mutation(api.teams.updateDefaults, { teamNumber: 581 });
	await expect(member.query(api.teams.getMine)).resolves.toMatchObject({ defaults: { teamNumber: 581 } });
	// Leaving a default out keeps it
	await admin.mutation(api.teams.updateDefaults, {});
	await expect(member.query(api.teams.getMine)).resolves.toMatchObject({ defaults: { teamNumber: 581 } });
	await admin.mutation(api.teams.updateDefaults, { teamNumber: null });
	await expect(member.query(api.teams.getMine)).resolves.toMatchObject({ defaults: { teamNumber: null } });
});

const bytes = (length: number) => new Uint8Array(length).fill(7).buffer;

async function membershipOf(t: TestConvex<typeof schema>, userId: Id<'users'>) {
	const membership = await t.run((ctx) =>
		ctx.db
			.query('memberships')
			.withIndex('by_user', (q) => q.eq('userId', userId))
			.unique(),
	);
	return membership!._id;
}

/** The Worker's side of Convex's calls, see `cloud/worker/dashboard-sync/admin-api.ts` */
function stubSync(responses: (() => Response)[] = []) {
	const requests: { path: string; body: unknown }[] = [];
	vi.stubGlobal(
		'fetch',
		vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init);
			const token = request.headers.get('Authorization')?.replace(/^Bearer /u, '') ?? '';
			expect(await verifyToken(syncSecret, 'admin', token)).toBeDefined();
			const path = request.url.replace(`${syncUrl}/dashboard-sync/admin/`, '');
			requests.push({ path, body: await request.json() });
			return responses.shift()?.() ?? Response.json({ ok: true });
		}),
	);
	return requests;
}

/** Run the scheduled requests to the Worker, including retries */
async function sendScheduled(t: TestConvex<typeof schema>) {
	await t.finishAllScheduledFunctions(() => vi.runAllTimers());
}

test('a team ticket registers dashboards once in request order and renews without a directory', async () => {
	const t = setup();
	const admin = await signIn(t);
	const teamId = await admin.client.mutation(api.teams.create, { name: 'Robodogs' });
	await t.run((ctx) => ctx.db.insert('cloudDashboards', { teamId, dashboardId: 'archive' }));
	const membershipId = await membershipOf(t, admin.userId);
	const connect = (dashboardIds: string[]) =>
		admin.client.mutation(api.cloudDashboards.connect, { membershipId, epoch: 0, dashboardIds });
	const { directory } = await connect(['current', 'archive', 'current']);
	await expect(verifyToken(syncSecret, 'directory', directory!)).resolves.toMatchObject({
		teamId,
		epoch: 0,
		dashboards: [{ id: 'current' }, { id: 'archive' }],
	});
	expect((await connect([])).directory).toBeUndefined();
	expect(await admin.client.query(api.cloudDashboards.list, {})).toEqual([
		{ dashboardId: 'archive' },
		{ dashboardId: 'current' },
	]);
});

test('dashboard tickets are gated on membership and epoch, and a removed member is disconnected', async () => {
	vi.useFakeTimers();
	try {
		const t = setup();
		const requests = stubSync([() => new Response(null, { status: 503 })]);
		const admin = await signIn(t);
		const member = await signIn(t);
		const outsider = await signIn(t);
		const dashboardId = 'aQ73MgP6J9k2YrX4';
		const teamId = await admin.client.mutation(api.teams.create, { name: 'Robodogs' });
		await outsider.client.mutation(api.teams.create, { name: 'Space Dogs' });
		const memberMembership = await t.run((ctx) =>
			ctx.db.insert('memberships', { userId: member.userId, teamId, role: 'member' }),
		);
		const adminMembership = await membershipOf(t, admin.userId);
		const connect = (client: typeof admin.client, membershipId: Id<'memberships'>, epoch = 0) =>
			client.mutation(api.cloudDashboards.connect, { membershipId, epoch, dashboardIds: [dashboardId] });

		await expect(connect(member.client, adminMembership)).rejects.toThrow('no longer on the team');
		await expect(connect(admin.client, adminMembership, 1)).rejects.toThrow('encryption changed');
		const { url, ticket, expires } = await connect(admin.client, adminMembership);
		expect(url).toBe(`${syncUrl}/dashboard-sync/team`);
		const verified = await verifyToken(syncSecret, 'team', ticket);
		expect(verified).toEqual({
			teamId,
			membershipId: adminMembership,
			epoch: 0,
			encrypted: false,
			admin: true,
			issued: expect.closeTo(Date.now(), -4),
			expires,
		});
		expect(expires - verified!.issued).toBe(ticketTtl);
		await expect(verifyToken('another secret', 'team', ticket)).resolves.toBeUndefined();
		await expect(verifyToken(syncSecret, 'receipt', ticket)).resolves.toBeUndefined();
		const memberTicket = await verifyToken(syncSecret, 'team', (await connect(member.client, memberMembership)).ticket);
		expect(memberTicket).toMatchObject({ membershipId: memberMembership, admin: false });

		// Connecting shares the dashboard once
		await expect(member.client.query(api.cloudDashboards.list)).resolves.toEqual([{ dashboardId }]);
		await expect(t.query(api.cloudDashboards.linkPreview, { dashboardId })).resolves.toEqual({ name: 'Robodogs' });
		await expect(outsider.client.query(api.cloudDashboards.list)).resolves.toEqual([]);

		// The Worker is told to close the removed member's connections, retrying when it can't be reached
		await admin.client.mutation(api.teams.removeMember, { membershipId: memberMembership });
		await sendScheduled(t);
		const revoke = { path: 'revoke', body: { teamId, membershipId: memberMembership } };
		expect(requests).toEqual([revoke, revoke]);
		await expect(connect(member.client, memberMembership)).rejects.toThrow('no longer on the team');
		// Rejoining doesn't bring back tickets for the old membership
		const rejoined = await t.run((ctx) =>
			ctx.db.insert('memberships', { userId: member.userId, teamId, role: 'member' }),
		);
		await expect(connect(member.client, memberMembership)).rejects.toThrow('no longer on the team');
		await t.run((ctx) => ctx.db.delete('memberships', rejoined));

		requests.length = 0;
		await admin.client.mutation(api.teams.remove, { teamId });
		await sendScheduled(t);
		expect(requests).toEqual([{ path: 'delete', body: { teamId, before: Number.MAX_SAFE_INTEGER } }]);
		await expect(t.query(api.cloudDashboards.linkPreview, { dashboardId })).resolves.toBeNull();
		await expect(t.run((ctx) => ctx.db.query('cloudDashboards').collect())).resolves.toEqual([]);
	} finally {
		vi.useRealTimers();
	}
});

test('changing end-to-end encryption needs a recent receipt from every dashboard, and refuses older edits', async () => {
	vi.useFakeTimers();
	try {
		const t = setup();
		const requests = stubSync();
		const admin = await signIn(t);
		const member = await signIn(t);
		const teamId = await admin.client.mutation(api.teams.create, { name: 'Robodogs' });
		const memberMembership = await t.run((ctx) =>
			ctx.db.insert('memberships', { userId: member.userId, teamId, role: 'member' }),
		);
		const adminMembership = await membershipOf(t, admin.userId);
		const connect = (dashboardId: string, epoch: number) =>
			admin.client.mutation(api.cloudDashboards.connect, {
				membershipId: adminMembership,
				epoch,
				dashboardIds: [dashboardId],
			});
		await connect('first', 0);
		await connect('second', 0);
		await admin.client.mutation(api.storage.save, { epoch: 0, stored: { connection: '{"kind":"s3"}' } });
		const token = await admin.client.mutation(api.invites.issue);
		const secretCheck = bytes(32);
		const receipt = async (dashboardId: string, extra: object = {}, secret = syncSecret, stagedAt = Date.now()) =>
			(await signToken(secret, 'receipt', { teamId, dashboardId, epoch: 1, baseSeq: 3, ...extra }, stagedAt)).token;
		const turnOn = async (receipts: Promise<string>[], extra: object = {}) =>
			admin.client.mutation(api.teams.setEncryption, {
				epoch: 0,
				secretCheck,
				receipts: await Promise.all(receipts),
				storage: { iv: bytes(12), ciphertext: bytes(64) },
				...extra,
			});

		await expect(
			member.client.mutation(api.teams.setEncryption, {
				epoch: 0,
				secretCheck,
				receipts: await Promise.all([receipt('first'), receipt('second')]),
			}),
		).rejects.toThrow('Only team admins');
		// Each dashboard must have staged a snapshot for the next epoch, recently, with the secret the Worker shares
		for (const receipts of [
			[receipt('first')],
			[receipt('first'), receipt('first')],
			[receipt('first'), receipt('second', { epoch: 2 })],
			[receipt('first'), receipt('second', { teamId: 'another team' })],
			[receipt('first'), receipt('second', {}, syncSecret, Date.now() - receiptTtl)],
			[receipt('first'), receipt('second', {}, 'another secret')],
		]) {
			await expect(turnOn(receipts)).rejects.toThrow('dashboards changed');
		}
		await expect(turnOn([receipt('first'), receipt('second')], { storage: undefined })).rejects.toThrow(
			'storage changed',
		);
		await turnOn([receipt('first'), receipt('second', {}, syncSecret, Date.now() - receiptTtl + 1000)]);
		await expect(turnOn([])).rejects.toThrow('encryption changed');

		await expect(member.client.query(api.teams.getMine)).resolves.toMatchObject({ epoch: 1, secretCheck });
		await expect(member.client.query(api.cloudDashboards.list)).resolves.toEqual([
			{ dashboardId: 'first' },
			{ dashboardId: 'second' },
		]);
		await expect(admin.client.query(api.invites.getMine)).resolves.toBeNull();
		const { client: invitee } = await signIn(t);
		await expect(invitee.mutation(api.invites.accept, { token })).rejects.toThrow('no longer valid');

		// Tickets for the old epoch are refused, and new ones say updates are encrypted
		await expect(
			member.client.mutation(api.cloudDashboards.connect, {
				membershipId: memberMembership,
				epoch: 0,
				dashboardIds: ['first'],
			}),
		).rejects.toThrow('encryption changed');
		await expect(verifyToken(syncSecret, 'team', (await connect('first', 1)).ticket)).resolves.toMatchObject({
			epoch: 1,
			encrypted: true,
		});

		// Losing the secret deletes what it protects, but not copies uploaded again under the new one
		await admin.client.mutation(api.teams.resetSecret, { epoch: 1, secretCheck: bytes(32) });
		await expect(member.client.query(api.cloudDashboards.list)).resolves.toEqual([]);
		await expect(member.client.query(api.storage.get)).resolves.toBeNull();
		await expect(member.client.query(api.teams.getMine)).resolves.toMatchObject({ epoch: 2 });
		await sendScheduled(t);
		expect(requests).toEqual([{ path: 'delete', body: { teamId, before: 2 } }]);

		// Turning it off keeps invite links
		const newToken = await admin.client.mutation(api.invites.issue);
		await admin.client.mutation(api.teams.setEncryption, { epoch: 2, secretCheck: null, receipts: [] });
		await expect(member.client.query(api.teams.getMine)).resolves.toMatchObject({ epoch: 3, secretCheck: null });
		await expect(admin.client.query(api.invites.getMine)).resolves.toBe(newToken);
	} finally {
		vi.useRealTimers();
	}
});

test('presence is shown only to current teammates, and deleted when a window leaves or stops refreshing it', async () => {
	vi.useFakeTimers();
	try {
		const t = setup();
		const admin = await signIn(t);
		const member = await signIn(t);
		const outsider = await signIn(t);
		const dashboardId = 'aQ73MgP6J9k2YrX4';
		const teamId = await admin.client.mutation(api.teams.create, { name: 'Robodogs' });
		await outsider.client.mutation(api.teams.create, { name: 'Space Dogs' });
		const memberMembership = await t.run((ctx) =>
			ctx.db.insert('memberships', { userId: member.userId, teamId, role: 'member' }),
		);
		const presence = (sessionId: string, data: number, extra: object = {}) => ({
			sessionId,
			dashboardId,
			epoch: 0,
			data: new Uint8Array([data]).buffer,
			...extra,
		});
		const listed = async (client: typeof admin.client) =>
			(await client.query(api.presence.list))?.map(({ userId, sessionId, data }) => [
				userId,
				sessionId,
				new Uint8Array(data)[0],
			]);

		// Not saved until the dashboard is in Cloud
		await expect(member.client.mutation(api.presence.update, presence('member-window', 1))).resolves.toBe(false);
		await admin.client.mutation(api.cloudDashboards.connect, {
			membershipId: await membershipOf(t, admin.userId),
			epoch: 0,
			dashboardIds: [dashboardId],
		});
		await expect(member.client.mutation(api.presence.update, presence('member-window', 1))).resolves.toBe(true);
		await expect(
			member.client.mutation(api.presence.update, presence('member-window', 1, { iv: bytes(12) })),
		).rejects.toThrow('Invalid');
		// Another account can't take over a window
		await expect(admin.client.mutation(api.presence.update, presence('member-window', 2))).rejects.toThrow('Invalid');
		await expect(outsider.client.mutation(api.presence.update, presence('outsider-window', 3))).resolves.toBe(false);
		await expect(listed(admin.client)).resolves.toEqual([[member.userId, 'member-window', 1]]);
		await expect(listed(outsider.client)).resolves.toEqual([]);
		await expect(t.query(api.presence.list)).resolves.toBeNull();

		// Refreshing keeps it past the first expiry
		await admin.client.mutation(api.presence.update, presence('admin-window', 4));
		vi.advanceTimersByTime(60_000);
		await member.client.mutation(api.presence.update, presence('member-window', 5));
		vi.advanceTimersByTime(20_000);
		await t.finishInProgressScheduledFunctions();
		await expect(listed(member.client)).resolves.toEqual([[member.userId, 'member-window', 5]]);
		vi.advanceTimersByTime(60_000);
		await t.finishInProgressScheduledFunctions();
		await expect(listed(admin.client)).resolves.toEqual([]);

		// A removed account disappears right away, and can't share presence anymore
		await member.client.mutation(api.presence.update, presence('member-window', 6));
		await admin.client.mutation(api.presence.update, presence('admin-window', 7));
		await admin.client.mutation(api.teams.removeMember, { membershipId: memberMembership });
		await expect(listed(admin.client)).resolves.toEqual([[admin.userId, 'admin-window', 7]]);
		await expect(member.client.mutation(api.presence.update, presence('member-window', 8))).rejects.toThrow(
			'no longer on a team',
		);

		await admin.client.mutation(api.presence.leave, { sessionId: 'admin-window' });
		await expect(listed(admin.client)).resolves.toEqual([]);
	} finally {
		vi.useRealTimers();
	}
});

test('members can transfer a robot only from the confirmed link and cannot manage the previous team', async () => {
	const t = setup();
	const a = await signIn(t);
	const b = await signIn(t);
	const teamId = await a.client.mutation(api.teams.create, { name: 'Practice' });
	await b.client.mutation(api.teams.create, { name: 'Competition' });
	const member = await signIn(t);
	const membershipId = await t.run((ctx) =>
		ctx.db.insert('memberships', { teamId, userId: member.userId, role: 'member' }),
	);
	const robotId = 'dfa49464-f859-4a0d-8c04-af174bc64435';
	const args = { robotId, membershipId, name: 'Practice', replace: null };
	const first = await member.client.mutation(api.teams.linkRobot, args);
	const other = await b.client.query(api.teams.getMine);
	if (!other) throw new Error('Expected a team');
	const transfer = { ...args, membershipId: other.membershipId };
	await expect(b.client.mutation(api.teams.linkRobot, transfer)).rejects.toThrow('link changed');
	await expect(
		b.client.query(api.teams.robotStatus, { robotId, membershipId: other.membershipId, connection: 'online' }),
	).resolves.toEqual({ ours: false, id: first });
	await expect(b.client.mutation(api.teams.updateRobotLink, { id: first, name: null })).rejects.toThrow();
	const second = await b.client.mutation(api.teams.linkRobot, { ...transfer, replace: first });
	expect(second).not.toBe(first);
	expect(await a.client.query(api.teams.linkedRobots)).toEqual([]);
	await expect(member.client.mutation(api.teams.linkRobot, { ...args, replace: first })).rejects.toThrow();
	await b.client.mutation(api.teams.updateRobotLink, { id: second, name: null });
	const third = await member.client.mutation(api.teams.linkRobot, args);
	expect(third).not.toBe(first);
	await member.client.mutation(api.teams.updateRobotLink, { id: third, name: 'New name' });
	expect(await a.client.query(api.teams.linkedRobots)).toEqual([{ id: third, robotId, name: 'New name' }]);
});

test('managed package downloads require a current grant and revision, independently of team storage', async () => {
	vi.stubEnv('CONVEX_SITE_URL', 'https://cloud.example.test');
	const t = setup();
	const admin = await signIn(t);
	const member = await signIn(t);
	const outsider = await signIn(t);
	const teamId = await admin.client.mutation(api.teams.create, { name: 'Robodogs' });
	await outsider.client.mutation(api.teams.create, { name: 'Robodogs' });
	const id = 'sample';
	const { publish, enroll, remove } = internal.registry;
	async function upload(version: string) {
		const storageId = await t.run((ctx) => ctx.storage.store(new Blob([version])));
		const hash = (await t.run((ctx) => ctx.db.system.get('_storage', storageId)))!.sha256;
		return { id, storageId, hash, version, studioVersion: '2026.7.0', name: 'Test', force: false };
	}
	const first = await upload('1.0.0');
	const path = '/registry/download?' + new URLSearchParams({ id, hash: first.hash });
	await t.mutation(publish, first);
	expect((await admin.client.query(api.registry.assigned))?.items).toEqual([]);
	const grant = { id, teamId, grant: true };
	expect(await t.mutation(enroll, grant)).toEqual({ changed: true });
	expect(await t.mutation(enroll, grant)).toEqual({ changed: false });
	await t.run((ctx) => ctx.db.insert('memberships', { userId: member.userId, teamId, role: 'member' }));
	expect((await member.client.query(api.registry.assigned))?.items).toMatchObject([{ id, hash: first.hash }]);
	expect((await outsider.client.query(api.registry.assigned))?.items).toEqual([]);
	expect((await outsider.client.fetch(path)).status).toBe(404);
	expect((await t.fetch(path)).status).toBe(404);
	expect(await (await member.client.fetch(path)).text()).toBe(first.version);
	expect(await t.mutation(publish, await upload('1.0.0'))).toEqual({ changed: false });
	expect(await t.mutation(publish, await upload('0.9.0'))).toHaveProperty('error');
	expect((await admin.client.fetch(path)).status).toBe(200);
	const next = await upload('1.1.0');
	await t.mutation(publish, next);
	expect((await member.client.fetch(path)).status).toBe(404);
	expect(await t.run((ctx) => ctx.storage.get(first.storageId))).toBeNull();
	const nextPath = '/registry/download?' + new URLSearchParams({ id, hash: next.hash });
	expect((await member.client.fetch(nextPath)).status).toBe(200);
	await t.mutation(enroll, { ...grant, grant: false });
	expect((await member.client.fetch(nextPath)).status).toBe(404);
	await t.mutation(enroll, grant);
	await t.mutation(remove, { id });
	expect((await member.client.query(api.registry.assigned))?.items).toEqual([]);
	expect(await t.run((ctx) => ctx.db.query('registryGrants').collect())).toEqual([]);
	expect(await t.run((ctx) => ctx.db.system.query('_storage').collect())).toEqual([]);
});

import { registerCore, sessionIdentity } from '@convex-dev/auth/test';
import type { ToolAnnotations } from '@convex-dev/mcp';
import { convexTest, type TestConvex } from 'convex-test';
import { afterEach, expect, test, vi } from 'vite-plus/test';
import docsCatalog from '../../docs/public/.well-known/ai-catalog.json';
import studioCatalog from '../../studio/public/.well-known/ai-catalog.json';
import mcpSchema from '../node_modules/@convex-dev/mcp/src/component/schema.ts';
import { api, components } from './_generated/api';
import type { Id } from './_generated/dataModel';
import schema from './schema';

const modules = import.meta.glob('./**/*.ts');

afterEach(() => vi.unstubAllEnvs());

function setup() {
	vi.stubEnv('CONVEX_CLOUD_URL', 'https://convex.example.test');
	vi.stubEnv('CONVEX_SITE_URL', 'https://cloud.example.test');
	vi.stubEnv('STUDIO_ORIGIN', 'https://studio.example.test');
	const t = convexTest(schema, modules);
	registerCore(t);
	// Without the component's own `register`, whose source doesn't type-check from here. Connecting through OAuth
	// needs its rate limiter, so these tests make connections directly, see `connect()`.
	t.registerComponent('mcp', mcpSchema, import.meta.glob('../node_modules/@convex-dev/mcp/src/component/**/*.ts'));
	return t;
}

test('all three public catalogs lead to the hosted MCP server without signing in', async () => {
	const t = setup();
	vi.stubEnv('CONVEX_SITE_URL', 'https://api.doglog.studio');
	const response = await t.fetch('/.well-known/ai-catalog.json');
	expect(response.headers.get('Content-Type')).toBe('application/ai-catalog+json');
	const catalog = await response.json();
	expect(catalog).toEqual(docsCatalog);
	expect(catalog).toEqual(studioCatalog);

	const [entry] = catalog.entries;
	const path = new URL(entry.url).pathname;
	const preflight = await t.fetch(path, { method: 'OPTIONS' });
	expect(preflight.headers.get('Access-Control-Allow-Headers')).toContain('If-None-Match');
	const card = await t.fetch(path, { headers: { Accept: entry.type } });
	expect(card.headers.get('Content-Type')).toBe('application/mcp-server-card+json');
	expect(card.headers.get('Access-Control-Allow-Origin')).toBe('*');
	const metadata = await card.json();
	expect(metadata.remotes).toMatchObject([{ type: 'streamable-http', url: 'https://api.doglog.studio/mcp' }]);
	const cached = await t.fetch(path, { headers: { 'If-None-Match': card.headers.get('ETag')! } });
	expect(cached.status).toBe(304);
	expect(cached.headers.get('Access-Control-Allow-Origin')).toBe('*');

	const account = await signIn(t);
	const agent = await connect(t, `user:${account.userId}`);
	const { serverInfo, protocolVersion } = await agent.initialize();
	expect(metadata).toMatchObject({ ...serverInfo, name: `studio.doglog/${serverInfo.name}` });
	expect(metadata.remotes[0].supportedProtocolVersions).toContain(protocolVersion);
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
	const membership = () =>
		t.run(
			async (ctx) =>
				(await ctx.db
					.query('memberships')
					.withIndex('by_user', (q) => q.eq('userId', userId))
					.unique())!,
		);
	return { userId, client: t.withIdentity(sessionIdentity(tokens)), membership };
}

async function sha256Hex(text: string) {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Connect an agent as `principal`, as the consent page would, returning its connection's ID and a client for the MCP
 * server. A team principal's admin is noted like `teamUserId` does.
 */
async function connect(t: TestConvex<typeof schema>, principal: string) {
	const [kind, , membershipId] = principal.split(':');
	if (kind === 'team') {
		await t.run(async (ctx) => {
			const membership = (await ctx.db.get('memberships', membershipId as Id<'memberships'>))!;
			const noted = await ctx.db
				.query('teamAgentAdmins')
				.withIndex('by_team_and_membership', (q) =>
					q.eq('teamId', membership.teamId).eq('membershipId', membership._id),
				)
				.unique();
			if (!noted) {
				await ctx.db.insert('teamAgentAdmins', {
					teamId: membership.teamId,
					membershipId: membership._id,
					userId: membership.userId,
				});
			}
		});
	}
	const token = `mcp_sk_${crypto.randomUUID()}`;
	const id = await t.mutation(components.mcp.grants.createApiKey, {
		userId: principal,
		name: 'Agent',
		scopes: [],
		resource: await t.query(api.agents.serverUrl),
		hash: await sha256Hex(token),
	});
	const request = async (method: string, params: object = {}) => {
		const response = await t.fetch('/mcp', {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${token}`,
				'Content-Type': 'application/json',
				Accept: 'application/json, text/event-stream',
				'MCP-Protocol-Version': '2025-06-18',
			},
			body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
		});
		return { status: response.status, body: response.ok ? await response.json() : null };
	};
	const listed = async () =>
		(await request('tools/list')).body.result.tools as {
			name: string;
			title?: string;
			inputSchema: { properties: Record<string, { description?: string }> };
			outputSchema?: object;
			annotations?: ToolAnnotations;
		}[];
	return {
		id,
		listed,
		initialize: async () => (await request('initialize', { protocolVersion: '2025-06-18' })).body.result,
		tools: async () => (await listed()).map(({ name }) => name),
		call: async (name: string, args: object = {}) => {
			const { status, body } = await request('tools/call', { name, arguments: args });
			// A tool the agent can't use is an error either way, a JSON-RPC one when it isn't listed
			return { status, isError: body?.error !== undefined || body?.result.isError === true };
		},
		error: async (name: string, args: object = {}) =>
			(await request('tools/call', { name, arguments: args })).body.result.content[0].text as string,
		result: async (name: string, args: object = {}) =>
			(await request('tools/call', { name, arguments: args })).body.result as {
				content: { type: string; text: string }[];
				structuredContent?: object;
			},
	};
}

async function createTeam(t: TestConvex<typeof schema>) {
	const admin = await signIn(t);
	const member = await signIn(t);
	const teamId = await admin.client.mutation(api.teams.create, { name: 'Robodogs' });
	await member.client.mutation(api.invites.accept, { token: await admin.client.mutation(api.invites.issue) });
	return { teamId, admin, member };
}

test('every listed MCP tool has a display name and all four hints', async () => {
	const t = setup();
	const { admin } = await createTeam(t);
	const agent = await connect(t, `user:${admin.userId}`);
	const account = await signIn(t);
	const withoutTeam = await connect(t, `user:${account.userId}`);
	const tools = [...(await agent.listed()), ...(await withoutTeam.listed())];
	for (const tool of tools) {
		expect(tool.title?.trim(), tool.name).toBeTruthy();
		expect(tool.annotations, tool.name).toMatchObject({
			readOnlyHint: expect.any(Boolean),
			destructiveHint: expect.any(Boolean),
			idempotentHint: expect.any(Boolean),
			openWorldHint: expect.any(Boolean),
		});
	}
	const hints = new Map(tools.map(({ name, annotations }) => [name, annotations]));
	expect(hints.get('storage_update')).toMatchObject({ openWorldHint: false, idempotentHint: true });
	expect(hints.get('member_update')?.destructiveHint).toBe(true);
	expect(hints.get('invite_create')?.idempotentHint).toBe(true);
	expect(hints.get('account_get')?.destructiveHint).toBe(false);
	expect(hints.get('dashboard_update')?.destructiveHint).toBe(false);
	expect(hints.get('dashboard_delete')?.destructiveHint).toBe(true);
	expect(hints.get('pane_update')?.destructiveHint).toBe(true);
	expect(hints.get('binding_delete')?.destructiveHint).toBe(true);
});

test('teams with end-to-end encryption only get run and file tools', async () => {
	const t = setup();
	const { teamId, member } = await createTeam(t);
	const agent = await connect(t, `user:${member.userId}`);
	expect(await agent.tools()).toEqual(
		expect.arrayContaining(['run_list', 'file_get', 'dashboard_list', 'robot_update']),
	);

	await t.run((ctx) => ctx.db.patch('teams', teamId, { secretCheck: new ArrayBuffer(16), epoch: 1 }));
	const tools = await agent.tools();
	expect(tools).toEqual(expect.arrayContaining(['run_list', 'run_update', 'file_list', 'file_get']));
	expect(tools.filter((name) => /^(dashboard|pane|binding|robot)_/u.test(name))).toEqual([]);
	// A client that cached the old list is refused too
	await expect(agent.call('robot_list')).resolves.toEqual({ status: 200, isError: true });
	await expect(agent.call('run_list')).resolves.toEqual({ status: 200, isError: false });
});

test("an account's connections lose the team with its membership, and the team connections it made only when asked", async () => {
	const t = setup();
	const { teamId, admin, member } = await createTeam(t);
	const memberId = (await member.membership())._id;
	await admin.client.mutation(api.teams.promote, { membershipId: memberId });
	const asMember = await connect(t, `user:${member.userId}`);
	const asTeam = await connect(t, `team:${teamId}:${memberId}`);
	const asTeamToo = await connect(t, `team:${teamId}:${memberId}`);
	await expect(member.client.query(api.agents.list)).resolves.toHaveLength(3);

	await admin.client.mutation(api.teams.removeMember, { membershipId: memberId });
	await expect(asMember.call('run_list')).resolves.toEqual({ status: 200, isError: true });
	await expect(asMember.call('account_get')).resolves.toEqual({ status: 200, isError: false });
	await expect(asTeam.call('run_list')).resolves.toEqual({ status: 200, isError: false });
	const listed = await admin.client.query(api.agents.list);
	expect(listed?.map(({ id, kind }) => ({ id, kind })).toSorted((a, b) => a.id.localeCompare(b.id))).toEqual(
		[asTeam.id, asTeamToo.id].map((id) => ({ id, kind: 'team' })).toSorted((a, b) => a.id.localeCompare(b.id)),
	);

	// Another admin disconnects one of them
	await admin.client.mutation(api.agents.disconnect, { id: asTeam.id, kind: 'team' });
	await expect(asTeam.call('run_list')).resolves.toMatchObject({ status: 401 });
	await expect(asTeamToo.call('run_list')).resolves.toEqual({ status: 200, isError: false });

	// Removing an admin can disconnect the team connections they made too
	const other = await signIn(t);
	await other.client.mutation(api.invites.accept, { token: await admin.client.mutation(api.invites.issue) });
	const otherId = (await other.membership())._id;
	await admin.client.mutation(api.teams.promote, { membershipId: otherId });
	const otherAsTeam = await connect(t, `team:${teamId}:${otherId}`);
	await admin.client.mutation(api.teams.removeMember, { membershipId: otherId, disconnectAgents: true });
	await expect(otherAsTeam.call('run_list')).resolves.toMatchObject({ status: 401 });
	await expect(asTeamToo.call('run_list')).resolves.toEqual({ status: 200, isError: false });
});

test("members can't see or disconnect the team's connections or each other's", async () => {
	const t = setup();
	const { teamId, admin, member } = await createTeam(t);
	const adminId = (await admin.membership())._id;
	const asAdmin = await connect(t, `user:${admin.userId}`);
	const asTeam = await connect(t, `team:${teamId}:${adminId}`);
	await expect(member.client.query(api.agents.list)).resolves.toEqual([]);
	for (const { id, kind } of [
		{ id: asAdmin.id, kind: 'member' },
		{ id: asTeam.id, kind: 'team' },
	] as const) {
		await expect(member.client.mutation(api.agents.disconnect, { id, kind })).rejects.toThrow(
			'You can’t disconnect this agent.',
		);
	}
	await expect(admin.client.query(api.agents.list)).resolves.toHaveLength(2);
});

test('hosted MCP tools describe every top-level parameter', async () => {
	const t = setup();
	const { admin } = await createTeam(t);
	const agent = await connect(t, `user:${admin.userId}`);
	for (const { name, inputSchema } of await agent.listed()) {
		for (const [key, property] of Object.entries(inputSchema.properties)) {
			expect.soft(property.description ?? '', `${name}.${key}`).toMatch(/\S/);
		}
	}
});

test('tool results hold only what their output schemas list, as structured content and the same JSON in text', async () => {
	const t = setup();
	const { member } = await createTeam(t);
	const path = '2027/CAPH/Q17/FRC_20270313_224012_CAPH_Q17.wpilog';
	await member.client.mutation(api.runs.apply, {
		changes: [{ type: 'add', kind: 'log', path, size: 2048, run: { key: '2027/CAPH/Q17' } }],
	});
	const runId = await t.run(async (ctx) => (await ctx.db.query('runs').first())!._id);
	const agent = await connect(t, `user:${member.userId}`);

	const voids = ['run_delete', 'file_delete', 'robot_delete', 'dashboard_delete'];
	const listed = await agent.listed();
	expect(listed.filter((tool) => tool.outputSchema === undefined).map(({ name }) => name)).toEqual(voids);

	// No sync bookkeeping, like the key Studio groups files by, and details read from the log's name
	const run = await agent.result('run_get', { runId });
	expect(run.structuredContent).toEqual({
		id: runId,
		start: '2027-03-13T22:40:12.000Z',
		event: 'CAPH',
		match: 'Q17',
		kind: 'qualification',
		missingDetails: true,
		files: [{ id: expect.any(String), kind: 'log', path, size: 2048, runId }],
	});
	expect(run.content).toEqual([
		{ type: 'text', text: 'CAPH Q17 has 1 file.' },
		{ type: 'text', text: JSON.stringify(run.structuredContent) },
	]);

	await expect(agent.result('run_delete', { runId })).resolves.toEqual({
		content: [{ type: 'text', text: 'Removed the run from Cloud.' }],
	});
});

test('an account without a team can only create or join one, then gets the tools its role allows', async () => {
	const t = setup();
	const { admin } = await createTeam(t);
	const account = await signIn(t);
	const agent = await connect(t, `user:${account.userId}`);
	expect((await agent.tools()).toSorted()).toEqual(
		['account_get', 'account_update', 'member_create', 'team_create'].toSorted(),
	);
	await expect(agent.call('run_list')).resolves.toMatchObject({ isError: true });

	const token = await admin.client.mutation(api.invites.issue);
	const invite = `https://studio.example.test/cloud?invite=${token}`;
	await expect(agent.call('member_create', { invite })).resolves.toEqual({ status: 200, isError: false });
	const tools = await agent.tools();
	expect(tools).toEqual(expect.arrayContaining(['run_list', 'member_list', 'member_delete']));
	for (const name of ['team_create', 'invite_create', 'storage_update']) {
		expect(tools).not.toContain(name);
	}
});

test('Cloud refuses a team secret anywhere in the input without acting on it', async () => {
	const t = setup();
	const { admin } = await createTeam(t);
	const account = await signIn(t);
	const agent = await connect(t, `user:${account.userId}`);
	const token = await admin.client.mutation(api.invites.issue);
	const secret = 'A'.repeat(43);

	for (const invite of [`https://studio.example.test/cloud?invite=${token}#secret=${secret}`, `${token}#${secret}`]) {
		await expect(agent.error('member_create', { invite })).resolves.toContain('team secret');
	}
	await expect(account.membership()).resolves.toBeNull();
	await expect(agent.error('account_update', { displayName: `secret=${secret}` })).resolves.toContain('team secret');
});

test("storage secrets go in but never come out, and changes merge into the team's connection", async () => {
	const t = setup();
	const { teamId, admin } = await createTeam(t);
	const agent = await connect(t, `user:${admin.userId}`);
	const stored = async () => {
		const row = await t.run((ctx) =>
			ctx.db
				.query('storageConnections')
				.withIndex('by_team', (q) => q.eq('teamId', teamId))
				.unique(),
		);
		return JSON.parse(row !== null && 'connection' in row ? row.connection : 'null') as unknown;
	};

	const saved = await agent.result('storage_update', {
		kind: 's3',
		provider: 'r2',
		endpoint: 'https://account.r2.cloudflarestorage.com',
		region: 'auto',
		bucket: 'logs',
		accessKeyId: 'key-id',
		secretAccessKey: 'very-secret',
	});
	expect(JSON.stringify(saved)).not.toContain('very-secret');
	expect(saved.structuredContent).toMatchObject({ connection: { bucket: 'logs' }, warning: expect.any(String) });

	await agent.result('storage_update', { bucket: 'other-logs' });
	await expect(stored()).resolves.toMatchObject({ bucket: 'other-logs', secretAccessKey: 'very-secret' });
	const read = await agent.result('storage_get');
	expect(JSON.stringify(read)).not.toContain('very-secret');
	expect(read.structuredContent).toEqual({
		connection: {
			kind: 's3',
			provider: 'r2',
			endpoint: 'https://account.r2.cloudflarestorage.com',
			region: 'auto',
			bucket: 'other-logs',
			accessKeyId: 'key-id',
			root: '',
		},
	});
});

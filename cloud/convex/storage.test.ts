import { registerCore, sessionIdentity } from '@convex-dev/auth/test';
import mcpSchema from '../node_modules/@convex-dev/mcp/src/component/schema.ts';
import { convexTest, type TestConvex } from 'convex-test';
import { afterEach, expect, test, vi } from 'vite-plus/test';
import { api, components } from './_generated/api';
import schema from './schema';

const modules = import.meta.glob('./**/*.ts');

afterEach(() => vi.unstubAllEnvs());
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
	const memberId = await t.run((ctx) =>
		ctx.db.insert('memberships', { userId: member.userId, teamId, role: 'member' }),
	);
	return { t, teamId, admin, member, memberId, outsider };
}

test('only admins save the connection, and only members read it', async () => {
	const { admin, member, memberId, outsider } = await setupTeam();
	const stored = { connection: '{"kind":"s3"}' };
	await expect(member.client.mutation(api.storage.save, { epoch: 0, stored })).rejects.toThrow('Only team admins');
	await expect(admin.client.mutation(api.storage.save, { epoch: 1, stored })).rejects.toThrow('encryption changed');
	await expect(
		admin.client.mutation(api.storage.save, { epoch: 0, stored: { iv: bytes(12), ciphertext: bytes(200) } }),
	).rejects.toThrow('Invalid storage connection');
	await admin.client.mutation(api.storage.save, { epoch: 0, stored });
	await expect(member.client.query(api.storage.get)).resolves.toEqual(stored);
	await expect(outsider.client.query(api.storage.get)).resolves.toBeNull();

	await expect(member.client.mutation(api.storage.remove)).rejects.toThrow('Only team admins');
	await admin.client.mutation(api.teams.removeMember, { membershipId: memberId });
	await expect(member.client.query(api.storage.get)).resolves.toBeNull();
	await admin.client.mutation(api.storage.remove);
	await expect(admin.client.query(api.storage.get)).resolves.toBeNull();
});

const extension = { key: 'a'.repeat(64), revision: 'A'.repeat(16), data: bytes(80) };

test('members publish and remove extensions with team storage and the current revision', async () => {
	const { admin, member, memberId, outsider, t, teamId } = await setupTeam();
	const edit = { membershipId: memberId, epoch: 0 };
	const publish = { ...edit, ...extension, previous: null };
	const remove = { ...edit, key: extension.key, revision: extension.revision };
	await expect(member.client.mutation(api.extensions.publish, publish)).rejects.toThrow('Connect team storage');
	await admin.client.mutation(api.storage.save, { epoch: 0, stored: { connection: '{}' } });
	await expect(outsider.client.mutation(api.extensions.publish, publish)).rejects.toThrow('no longer on the team');
	await expect(member.client.mutation(api.extensions.publish, { ...publish, iv: bytes(12) })).rejects.toThrow(
		'Invalid extension',
	);
	await member.client.mutation(api.extensions.publish, publish);
	await expect(outsider.client.query(api.extensions.list)).resolves.toBeNull();
	await expect(outsider.client.mutation(api.extensions.remove, remove)).rejects.toThrow('no longer on the team');
	await expect(admin.client.query(api.extensions.list)).resolves.toEqual([{ ...extension, iv: null }]);
	await expect(
		member.client.mutation(api.extensions.publish, { ...publish, previous: extension.revision, data: bytes(80, 9) }),
	).rejects.toThrow('new extension revision');
	const next = { ...publish, revision: 'B'.repeat(16), previous: extension.revision };
	await member.client.mutation(api.extensions.publish, next);
	await expect(member.client.mutation(api.extensions.publish, publish)).rejects.toThrow('changed this extension');
	await expect(member.client.mutation(api.extensions.remove, remove)).rejects.toThrow('changed this extension');
	await member.client.mutation(api.extensions.remove, { ...remove, revision: next.revision });
	await expect(admin.client.query(api.extensions.list)).resolves.toEqual([]);
	await member.client.mutation(api.extensions.publish, publish);
	await admin.client.mutation(api.teams.removeMember, { membershipId: memberId });
	await expect(member.client.mutation(api.extensions.remove, remove)).rejects.toThrow('no longer on the team');
	await admin.client.mutation(api.teams.remove, { teamId });
	await expect(t.run((ctx) => ctx.db.query('extensions').collect())).resolves.toEqual([]);
});

test('changing encryption requires every extension at its current revision and resetting deletes them', async () => {
	const { admin, member, memberId } = await setupTeam();
	await admin.client.mutation(api.storage.save, { epoch: 0, stored: { connection: '{}' } });
	const publish = { membershipId: memberId, epoch: 0, ...extension, previous: null };
	await member.client.mutation(api.extensions.publish, publish);
	const turnOn = { epoch: 0, receipts: [], secretCheck: bytes(32), storage: { iv: bytes(12), ciphertext: bytes(100) } };
	const encrypted = { ...extension, iv: bytes(12), data: bytes(96) };
	await expect(admin.client.mutation(api.teams.setEncryption, turnOn)).rejects.toThrow('extensions changed');
	await expect(
		admin.client.mutation(api.teams.setEncryption, {
			...turnOn,
			extensions: [{ ...encrypted, revision: 'B'.repeat(16) }],
		}),
	).rejects.toThrow('extensions changed');
	await expect(admin.client.mutation(api.teams.setEncryption, { ...turnOn, extensions: [extension] })).rejects.toThrow(
		'Invalid extension',
	);
	await admin.client.mutation(api.teams.setEncryption, { ...turnOn, extensions: [encrypted] });
	await expect(member.client.query(api.extensions.list)).resolves.toEqual([encrypted]);
	await expect(member.client.mutation(api.extensions.publish, publish)).rejects.toThrow('encryption changed');
	await admin.client.mutation(api.teams.resetSecret, { epoch: 1, secretCheck: bytes(32, 9) });
	await expect(member.client.query(api.extensions.list)).resolves.toEqual([]);
});

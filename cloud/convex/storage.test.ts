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

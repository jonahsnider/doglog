import { registerCore, sessionIdentity } from '@convex-dev/auth/test';
import { convexTest, type TestConvex } from 'convex-test';
import { afterEach, expect, test, vi } from 'vite-plus/test';
import { api, components } from './_generated/api';
import type { Id } from './_generated/dataModel';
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
	return { t, admin, adminId, member, memberId, outsider };
}

const projectId = 'aQ73MgP6J9k2YrX4';

test('a save made over someone else’s is refused, and projects are only shown to the team', async () => {
	const { admin, adminId, member, memberId, outsider } = await setupTeam();
	const save = (membershipId: Id<'memberships'>, revision: number | null, client = member.client) =>
		client.mutation(api.robotProjects.save, { membershipId, epoch: 0, projectId, revision, data: bytes(8) });

	await expect(save(memberId, 0)).rejects.toThrow('removed from Cloud');
	await expect(save(memberId, null)).resolves.toBe(1);
	// Both members opened revision 1, the second save would replace the first one's changes
	await expect(save(adminId, 1, admin.client)).resolves.toBe(2);
	await expect(save(memberId, 1)).rejects.toThrow('saved this robot project since');
	await expect(save(memberId, null)).rejects.toThrow('saved this robot project since');
	await expect(member.client.query(api.robotProjects.list)).resolves.toEqual([{ projectId, revision: 2 }]);
	await expect(member.client.query(api.robotProjects.get, { projectId })).resolves.toEqual({
		revision: 2,
		iv: null,
		data: bytes(8),
	});
	await expect(outsider.client.query(api.robotProjects.list)).resolves.toBeNull();
	await expect(outsider.client.query(api.robotProjects.get, { projectId })).resolves.toBeNull();
	await outsider.client.mutation(api.robotProjects.remove, { projectId });
	await expect(member.client.query(api.robotProjects.list)).resolves.toHaveLength(1);
	// Encrypted projects are refused while the team doesn't use end-to-end encryption
	await expect(
		member.client.mutation(api.robotProjects.save, {
			membershipId: memberId,
			epoch: 0,
			projectId: 'bQ73MgP6J9k2YrX4',
			revision: null,
			iv: bytes(12),
			data: bytes(8),
		}),
	).rejects.toThrow('Invalid robot project');

	await member.client.mutation(api.robotProjects.remove, { projectId });
	await expect(member.client.query(api.robotProjects.list)).resolves.toEqual([]);
});

test('end-to-end encryption replaces every robot project at its latest revision', async () => {
	const { admin, adminId, member } = await setupTeam();
	await admin.client.mutation(api.robotProjects.save, {
		membershipId: adminId,
		epoch: 0,
		projectId,
		revision: null,
		data: bytes(8),
	});
	const turnOn = { epoch: 0, secretCheck: bytes(32), dashboards: [] };
	const encrypted = (revision: number) => ({ projectId, revision, iv: bytes(12), data: bytes(24) });

	await expect(admin.client.mutation(api.teams.setEncryption, turnOn)).rejects.toThrow('robot projects changed');
	await expect(
		admin.client.mutation(api.teams.setEncryption, { ...turnOn, robotProjects: [encrypted(0)] }),
	).rejects.toThrow('robot projects changed');
	await expect(
		admin.client.mutation(api.teams.setEncryption, {
			...turnOn,
			robotProjects: [{ projectId, revision: 1, data: bytes(8) }],
		}),
	).rejects.toThrow('Invalid robot project');
	await admin.client.mutation(api.teams.setEncryption, { ...turnOn, robotProjects: [encrypted(1)] });
	await expect(member.client.query(api.robotProjects.get, { projectId })).resolves.toEqual({
		revision: 2,
		iv: bytes(12),
		data: bytes(24),
	});

	// Nobody can read them after replacing a secret nobody had
	await admin.client.mutation(api.teams.resetSecret, { epoch: 1, secretCheck: bytes(32, 9) });
	await expect(member.client.query(api.robotProjects.list)).resolves.toEqual([]);
});

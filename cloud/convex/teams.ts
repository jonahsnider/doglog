import { getAuthUserId } from '@convex-dev/auth/server';
import { ConvexError, v } from 'convex/values';
import { deleteTeamConnections, disconnectMembership } from './agents';
import { replaceApiKey } from './apiKeys';
import { checkReceipts, deleteTeamDashboards, revokeDashboardAccess } from './cloudDashboards';
import type { Doc, Id } from './_generated/dataModel';
import { type DatabaseReader, mutation, type MutationCtx, query, type QueryCtx } from './_generated/server';
import { deleteTeamRobotProjects, replaceTeamRobotProjects } from './robotProjects';
import { deleteTeamRuns } from './runs';
import { deleteTeamStorage, replaceConnection, vConnection } from './storage';

export function getMembership(db: DatabaseReader, userId: Id<'users'>) {
	return db
		.query('memberships')
		.withIndex('by_user', (q) => q.eq('userId', userId))
		.unique();
}

async function isOnlyTeamMember(db: DatabaseReader, teamId: Id<'teams'>) {
	const members = await db
		.query('memberships')
		.withIndex('by_team', (q) => q.eq('teamId', teamId))
		.take(2);
	return members.length === 1;
}

async function hasOtherAdmin(db: DatabaseReader, membership: Doc<'memberships'>) {
	const otherAdmin = await db
		.query('memberships')
		.withIndex('by_team', (q) => q.eq('teamId', membership.teamId))
		.filter((q) => q.and(q.eq(q.field('role'), 'admin'), q.neq(q.field('_id'), membership._id)))
		.first();
	return otherAdmin !== null;
}

// Removes the account's membership, closes its connections to the team's dashboards, disconnects its agents (and with
// `teamAgentsToo` the team's agents it connected), and replaces the API key they could read from the team's storage. A
// former member is treated like one who never joined. The team secret stays, see the team-secret spec's removing a member.
async function endMembership(ctx: MutationCtx, membership: Doc<'memberships'>, teamAgentsToo = false) {
	await ctx.db.delete('memberships', membership._id);
	await revokeDashboardAccess(ctx, membership);
	await disconnectMembership(ctx, membership, teamAgentsToo);
	await replaceApiKey(ctx, membership.teamId);
}

async function revokeInvites(ctx: MutationCtx, teamId: Id<'teams'>) {
	const admins = ctx.db.query('memberships').withIndex('by_team', (q) => q.eq('teamId', teamId));
	for await (const member of admins) {
		if (member.role === 'admin' && member.inviteToken !== undefined) {
			await ctx.db.patch('memberships', member._id, { inviteToken: undefined });
		}
	}
}

async function getAdminTeam(ctx: QueryCtx, epoch: number) {
	const userId = await getAuthUserId(ctx);
	const membership = userId ? await getMembership(ctx.db, userId) : null;
	if (membership?.role !== 'admin') {
		throw new ConvexError('Only team admins can change end-to-end encryption.');
	}
	const team = await ctx.db.get('teams', membership.teamId);
	if (team?.epoch !== epoch) {
		throw new ConvexError('Your team’s end-to-end encryption changed. Try again.');
	}
	return team;
}

const secretCheckLength = 32;

/**
 * Turn end-to-end encryption on or off, or replace the team secret, see the team-secret spec. The admin's Studio stages
 * every Cloud dashboard as one snapshot encoded for the new mode and sends their receipts, see `checkReceipts`, along
 * with every robot project and the storage connection encoded for it. `secretCheck` is set for a new secret, `null` to
 * turn it off. A new secret revokes every invite link, since they carry the old one.
 */
export const setEncryption = mutation({
	args: {
		epoch: v.number(),
		secretCheck: v.union(v.bytes(), v.null()),
		receipts: v.array(v.string()),
		// Optional for Studio from before robot projects, which can't change a team that has them
		robotProjects: v.optional(
			v.array(v.object({ projectId: v.string(), revision: v.number(), iv: v.optional(v.bytes()), data: v.bytes() })),
		),
		storage: v.optional(vConnection),
	},
	handler: async (ctx, { epoch, secretCheck, receipts, robotProjects = [], storage }) => {
		const team = await getAdminTeam(ctx, epoch);
		if (secretCheck !== null && secretCheck.byteLength !== secretCheckLength) {
			throw new ConvexError('Invalid team secret.');
		}
		if (secretCheck === null && team.secretCheck === undefined) {
			return;
		}
		await checkReceipts(ctx, team, receipts);
		const changes = { epoch: epoch + 1, secretCheck: secretCheck ?? undefined };
		await ctx.db.patch('teams', team._id, changes);
		const updated = { ...team, ...changes };
		await replaceTeamRobotProjects(ctx, updated, robotProjects);
		await replaceConnection(ctx, updated, storage);
		if (secretCheck !== null) {
			await revokeInvites(ctx, team._id);
		}
	},
});

/**
 * Replace the team secret when no admin's device has it. Nobody can read the team's Cloud dashboards, robot projects,
 * and storage connection anymore, so they're deleted, but not its runs. Devices with copies of the dashboards upload them again.
 */
export const resetSecret = mutation({
	args: { epoch: v.number(), secretCheck: v.bytes() },
	handler: async (ctx, { epoch, secretCheck }) => {
		const team = await getAdminTeam(ctx, epoch);
		if (team.secretCheck === undefined || secretCheck.byteLength !== secretCheckLength) {
			throw new ConvexError('Invalid team secret.');
		}
		await ctx.db.patch('teams', team._id, { epoch: epoch + 1, secretCheck });
		// Copies devices upload again under the new secret stay
		await deleteTeamDashboards(ctx, team._id, epoch + 1);
		await deleteTeamRobotProjects(ctx, team._id);
		await deleteTeamStorage(ctx, team._id);
		await revokeInvites(ctx, team._id);
	},
});

export const create = mutation({
	args: { name: v.string() },
	handler: async (ctx, args) => {
		const userId = await getAuthUserId(ctx);
		if (!userId || !(await ctx.db.get('users', userId))) {
			throw new ConvexError('Sign in to create a team.');
		}
		if (await getMembership(ctx.db, userId)) {
			throw new ConvexError('You already belong to a team.');
		}
		const name = args.name.trim();
		if (!name) {
			throw new ConvexError('Enter a team name.');
		}
		const teamId = await ctx.db.insert('teams', { name, epoch: 0 });
		await ctx.db.insert('memberships', { userId, teamId, role: 'admin' });
		return teamId;
	},
});

export const remove = mutation({
	args: { teamId: v.id('teams') },
	handler: async (ctx, { teamId }) => {
		const userId = await getAuthUserId(ctx);
		const membership = userId ? await getMembership(ctx.db, userId) : null;
		if (membership?.teamId !== teamId || membership.role !== 'admin' || !(await isOnlyTeamMember(ctx.db, teamId))) {
			throw new ConvexError('You can only delete a team when you’re its only member and an admin.');
		}
		await ctx.db.delete('memberships', membership._id);
		await deleteTeamDashboards(ctx, teamId, Number.MAX_SAFE_INTEGER);
		await deleteTeamRobotProjects(ctx, teamId);
		await deleteTeamStorage(ctx, teamId);
		await deleteTeamRuns(ctx, teamId);
		await deleteTeamConnections(ctx, teamId);
		await ctx.db.delete('teams', teamId);
	},
});

export const promote = mutation({
	args: { membershipId: v.id('memberships') },
	handler: async (ctx, { membershipId }) => {
		const callerId = await getAuthUserId(ctx);
		const caller = callerId ? await getMembership(ctx.db, callerId) : null;
		if (caller?.role !== 'admin') {
			throw new ConvexError('Only team admins can promote members.');
		}
		const member = await ctx.db.get('memberships', membershipId);
		if (member?.teamId !== caller.teamId) {
			throw new ConvexError('That account is not a member of your team.');
		}
		if (member.role === 'member') {
			await ctx.db.patch('memberships', member._id, { role: 'admin' });
		}
	},
});

export const demote = mutation({
	args: { membershipId: v.id('memberships') },
	handler: async (ctx, { membershipId }) => {
		const callerId = await getAuthUserId(ctx);
		const caller = callerId ? await getMembership(ctx.db, callerId) : null;
		if (caller?.role !== 'admin') {
			throw new ConvexError('Only team admins can remove admin rights.');
		}
		const member = await ctx.db.get('memberships', membershipId);
		if (member?.teamId !== caller.teamId) {
			throw new ConvexError('That account is not a member of your team.');
		}
		if (member.role === 'member') {
			return;
		}
		if (member._id === caller._id && !(await hasOtherAdmin(ctx.db, caller))) {
			throw new ConvexError('Make another member an admin before stepping down.');
		}
		await ctx.db.replace('memberships', member._id, {
			userId: member.userId,
			teamId: member.teamId,
			role: 'member',
		});
	},
});

export const leave = mutation({
	args: {},
	handler: async (ctx) => {
		const userId = await getAuthUserId(ctx);
		const membership = userId ? await getMembership(ctx.db, userId) : null;
		if (!membership) {
			throw new ConvexError('You’re not on a team.');
		}
		if (await isOnlyTeamMember(ctx.db, membership.teamId)) {
			throw new ConvexError('You’re the only member. Delete the team instead.');
		}
		if (membership.role === 'admin' && !(await hasOtherAdmin(ctx.db, membership))) {
			throw new ConvexError('Make another member an admin before leaving.');
		}
		await endMembership(ctx, membership);
	},
});

/** `disconnectAgents` also disconnects the agents they connected as the team, see the cloud-mcp spec */
export const removeMember = mutation({
	args: { membershipId: v.id('memberships'), disconnectAgents: v.optional(v.boolean()) },
	handler: async (ctx, { membershipId, disconnectAgents }) => {
		const callerId = await getAuthUserId(ctx);
		const caller = callerId ? await getMembership(ctx.db, callerId) : null;
		if (caller?.role !== 'admin') {
			throw new ConvexError('Only team admins can remove members.');
		}
		const member = await ctx.db.get('memberships', membershipId);
		if (member?.teamId !== caller.teamId) {
			throw new ConvexError('That account is not a member of your team.');
		}
		if (member._id === caller._id) {
			throw new ConvexError('Leave the team instead of removing yourself.');
		}
		await endMembership(ctx, member, disconnectAgents === true);
	},
});

/** Changes the given team defaults, `null` clears one so members' Studios use their own setting */
export const updateDefaults = mutation({
	args: { teamNumber: v.optional(v.union(v.number(), v.null())) },
	handler: async (ctx, { teamNumber }) => {
		const userId = await getAuthUserId(ctx);
		const membership = userId ? await getMembership(ctx.db, userId) : null;
		if (membership?.role !== 'admin') {
			throw new ConvexError('Only team admins can change team defaults.');
		}
		// The same team numbers Studio connects to
		if (typeof teamNumber === 'number' && !(Number.isInteger(teamNumber) && teamNumber >= 1 && teamNumber <= 99_999)) {
			throw new ConvexError('Enter a team number from 1 to 99999.');
		}
		const team = await ctx.db.get('teams', membership.teamId);
		const defaults = { ...team?.defaults };
		if (teamNumber !== undefined) {
			defaults.teamNumber = teamNumber ?? undefined;
		}
		await ctx.db.patch('teams', membership.teamId, { defaults });
	},
});

export const listMembers = query({
	args: {},
	handler: async (ctx) => {
		const userId = await getAuthUserId(ctx);
		const membership = userId ? await getMembership(ctx.db, userId) : null;
		if (!membership) {
			return null;
		}
		const members = await ctx.db
			.query('memberships')
			.withIndex('by_team', (q) => q.eq('teamId', membership.teamId))
			.collect();
		return {
			canPromote: membership.role === 'admin',
			canRemove: membership.role === 'admin',
			canDemote:
				membership.role === 'admin' &&
				members.some((member) => member.role === 'admin' && member._id !== membership._id),
			members: await Promise.all(
				members.map(async (member) => ({
					id: member._id,
					role: member.role,
					isYou: member._id === membership._id,
					displayName: (await ctx.db.get('users', member.userId))?.displayName ?? null,
				})),
			),
		};
	},
});

export const getMine = query({
	args: {},
	handler: async (ctx) => {
		const userId = await getAuthUserId(ctx);
		if (!userId) {
			return null;
		}
		const membership = await getMembership(ctx.db, userId);
		if (!membership) {
			return null;
		}
		const team = await ctx.db.get('teams', membership.teamId);
		// Lets the Cloud page reserve the members list's rows before `listMembers` loads
		const memberCount = (
			await ctx.db
				.query('memberships')
				.withIndex('by_team', (q) => q.eq('teamId', membership.teamId))
				.collect()
		).length;
		const onlyMember = memberCount === 1;
		return team
			? {
					id: team._id,
					membershipId: membership._id,
					name: team.name,
					role: membership.role,
					memberCount,
					defaults: { teamNumber: team.defaults?.teamNumber ?? null },
					epoch: team.epoch,
					secretCheck: team.secretCheck ?? null,
					canDelete: membership.role === 'admin' && onlyMember,
					canLeave: !onlyMember && (membership.role === 'member' || (await hasOtherAdmin(ctx.db, membership))),
				}
			: null;
	},
});

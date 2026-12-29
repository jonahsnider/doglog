import { getAuthUserId } from '@convex-dev/auth/server';
import { ConvexError, convexToJson, v } from 'convex/values';
import { identifyTeam, type Source, track } from './analytics';
import { deleteTeamConnections, disconnectTeamConnections } from './agents';
import { deleteApiKeys } from './apiKeys';
import { checkReceipts, deleteTeamDashboards, revokeDashboardAccess } from './cloudDashboards';
import type { Doc, Id } from './_generated/dataModel';
import {
	type DatabaseReader,
	internalMutation,
	internalQuery,
	mutation,
	type MutationCtx,
	query,
	type QueryCtx,
} from './_generated/server';
import { deleteTeamExtensions, replaceTeamExtensions } from './extensions';
import { deleteTeamRobotProjects, replaceTeamRobotProjects } from './robotProjects';
import { deleteTeamRuns } from './runs';
import { deleteTeamStorage, getConnection, replaceConnection, vConnection } from './storage';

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

// Removes the account's membership, closes its connections to the team's dashboards, with `teamAgentsToo` disconnects
// the team's agents it connected, and revokes the API key they could read from the team's storage. A former member is
// treated like one who never joined, so their own agents can't reach the team anymore either. The team secret stays,
// see the team-secret spec's removing a member.
export async function endMembership(ctx: MutationCtx, membership: Doc<'memberships'>, teamAgentsToo = false) {
	if (membership.role === 'member' && membership.sso) {
		await ctx.db.delete('ssoGrants', membership.sso);
	}
	await ctx.db.delete('memberships', membership._id);
	await revokeDashboardAccess(ctx, membership);
	if (teamAgentsToo) {
		await disconnectTeamConnections(ctx, membership);
	}
	await deleteApiKeys(ctx, membership.teamId);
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
 * with every robot project, extension, and the storage connection encoded for it. `secretCheck` is set for a new secret, `null` to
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
		extensions: v.optional(
			v.array(v.object({ key: v.string(), revision: v.string(), iv: v.optional(v.bytes()), data: v.bytes() })),
		),
		storage: v.optional(vConnection),
	},
	handler: async (ctx, { epoch, secretCheck, receipts, robotProjects = [], extensions = [], storage }) => {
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
		await replaceTeamExtensions(ctx, updated, extensions);
		await replaceConnection(ctx, updated, storage);
		if (secretCheck !== null) {
			await revokeInvites(ctx, team._id);
		}
	},
});

/**
 * Replace the team secret when no admin's device has it. Nobody can read the team's Cloud dashboards, robot projects, extensions,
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
		await deleteTeamExtensions(ctx, team._id);
		await deleteTeamStorage(ctx, team._id);
		await revokeInvites(ctx, team._id);
	},
});

async function createTeam(ctx: MutationCtx, userId: Id<'users'> | null, rawName: string, source: Source) {
	if (!userId || !(await ctx.db.get('users', userId))) {
		throw new ConvexError('Sign in to create a team.');
	}
	if (await getMembership(ctx.db, userId)) {
		throw new ConvexError('You already belong to a team.');
	}
	const name = rawName.trim();
	if (!name) {
		throw new ConvexError('Enter a team name.');
	}
	const teamId = await ctx.db.insert('teams', { name, epoch: 0 });
	await ctx.db.insert('memberships', { userId, teamId, role: 'admin' });
	await identifyTeam(ctx, teamId, userId, name, null);
	await track(ctx, userId, { event: 'cloud:team_create', team_id: teamId, source });
	return teamId;
}

export const create = mutation({
	args: { name: v.string() },
	handler: async (ctx, { name }) => createTeam(ctx, await getAuthUserId(ctx), name, 'studio'),
});

/** `create` for an agent acting as `userId`, see the cloud-mcp spec */
export const agentCreate = internalMutation({
	args: { userId: v.id('users'), name: v.string() },
	handler: (ctx, { userId, name }) => createTeam(ctx, userId, name, 'agent'),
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
		await deleteTeamExtensions(ctx, teamId);
		for await (const grant of ctx.db
			.query('registryGrants')
			.withIndex('by_team_extension', (q) => q.eq('teamId', teamId))) {
			await ctx.db.delete('registryGrants', grant._id);
		}
		await deleteTeamStorage(ctx, teamId);
		await deleteTeamRuns(ctx, teamId);
		await deleteTeamConnections(ctx, teamId);
		for await (const link of ctx.db.query('robotLinks').withIndex('by_team', (q) => q.eq('teamId', teamId))) {
			await ctx.db.delete('robotLinks', link._id);
		}
		const provider = await ctx.db
			.query('ssoProviders')
			.withIndex('by_team', (q) => q.eq('teamId', teamId))
			.unique();
		if (provider) {
			await ctx.db.delete('ssoProviders', provider._id);
		}
		await ctx.db.delete('teams', teamId);
		await identifyTeam(ctx, teamId, membership.userId, null, null);
		await track(ctx, membership.userId, { event: 'cloud:team_delete', team_id: teamId, source: 'studio' });
	},
});

async function callerMembership(ctx: QueryCtx) {
	const userId = await getAuthUserId(ctx);
	return userId ? getMembership(ctx.db, userId) : null;
}

/** A member of the caller's team, by an ID that may have come from an agent */
async function teamMember(ctx: QueryCtx, caller: Doc<'memberships'>, memberId: string) {
	const id = ctx.db.normalizeId('memberships', memberId);
	const member = id && (await ctx.db.get('memberships', id));
	if (member?.teamId !== caller.teamId) {
		throw new ConvexError('That account is not a member of your team.');
	}
	return member;
}

async function promoteMember(ctx: MutationCtx, caller: Doc<'memberships'> | null, memberId: string) {
	if (caller?.role !== 'admin') {
		throw new ConvexError('Only team admins can promote members.');
	}
	const member = await teamMember(ctx, caller, memberId);
	if (member.role === 'member' && member.sso) {
		throw new ConvexError('Members who joined through SSO can’t become admins. Invite them separately first.');
	}
	if (member.role === 'member') {
		await ctx.db.patch('memberships', member._id, { role: 'admin' });
	}
}

async function demoteMember(ctx: MutationCtx, caller: Doc<'memberships'> | null, memberId: string) {
	if (caller?.role !== 'admin') {
		throw new ConvexError('Only team admins can remove admin rights.');
	}
	const member = await teamMember(ctx, caller, memberId);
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
}

export const promote = mutation({
	args: { membershipId: v.id('memberships') },
	handler: async (ctx, { membershipId }) => promoteMember(ctx, await callerMembership(ctx), membershipId),
});

export const demote = mutation({
	args: { membershipId: v.id('memberships') },
	handler: async (ctx, { membershipId }) => demoteMember(ctx, await callerMembership(ctx), membershipId),
});

async function leaveTeam(ctx: MutationCtx, membership: Doc<'memberships'> | null, source: Source) {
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
	await track(ctx, membership.userId, { event: 'cloud:team_leave', team_id: membership.teamId, source });
}

export const leave = mutation({
	args: {},
	handler: async (ctx) => leaveTeam(ctx, await callerMembership(ctx), 'studio'),
});

async function removeTeamMember(
	ctx: MutationCtx,
	caller: Doc<'memberships'> | null,
	memberId: string,
	disconnectAgents: boolean,
	source: Source,
) {
	if (caller?.role !== 'admin') {
		throw new ConvexError('Only team admins can remove members.');
	}
	const member = await teamMember(ctx, caller, memberId);
	if (member._id === caller._id) {
		throw new ConvexError('Leave the team instead of removing yourself.');
	}
	await endMembership(ctx, member, disconnectAgents);
	await track(ctx, caller.userId, { event: 'cloud:member_remove', team_id: caller.teamId, source });
}

/** `disconnectAgents` also disconnects the agents they connected as the team, see the cloud-mcp spec */
export const removeMember = mutation({
	args: { membershipId: v.id('memberships'), disconnectAgents: v.optional(v.boolean()) },
	handler: async (ctx, { membershipId, disconnectAgents }) =>
		removeTeamMember(ctx, await callerMembership(ctx), membershipId, disconnectAgents === true, 'studio'),
});

async function updateTeamDefaults(
	ctx: MutationCtx,
	membership: Doc<'memberships'> | null,
	teamNumber: number | null | undefined,
) {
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
	if (team && defaults.teamNumber !== team.defaults?.teamNumber) {
		await identifyTeam(ctx, membership.teamId, membership.userId, team.name, defaults.teamNumber ?? null);
	}
}

/** Changes the given team defaults, `null` clears one so members' Studios use their own setting */
export const updateDefaults = mutation({
	args: { teamNumber: v.optional(v.union(v.number(), v.null())) },
	handler: async (ctx, { teamNumber }) => updateTeamDefaults(ctx, await callerMembership(ctx), teamNumber),
});

// For agents acting as an account, see the cloud-mcp spec. `membershipId` is the account's membership when the agent
// called, and each checks it again, since it may have ended since.

/** The membership if it still exists, so a stale one fails like not being on a team */
function membershipOf(ctx: QueryCtx, membershipId: Id<'memberships'>) {
	return ctx.db.get('memberships', membershipId);
}

/** The team as `team_get` returns it */
export const agentGet = internalQuery({
	args: { teamId: v.id('teams') },
	handler: async (ctx, { teamId }) => {
		const team = await ctx.db.get('teams', teamId);
		if (!team) {
			throw new ConvexError('The team was deleted.');
		}
		const members = await ctx.db
			.query('memberships')
			.withIndex('by_team', (q) => q.eq('teamId', teamId))
			.collect();
		return {
			id: team._id,
			name: team.name,
			defaultTeamNumber: team.defaults?.teamNumber ?? null,
			encrypted: team.secretCheck !== undefined,
			memberCount: members.length,
		};
	},
});

/** The members as `member_list` returns them, `membershipId` is who's asking, if it's a member */
export const agentMembers = internalQuery({
	args: { teamId: v.id('teams'), membershipId: v.optional(v.id('memberships')) },
	handler: async (ctx, { teamId, membershipId }) => {
		const members = await ctx.db
			.query('memberships')
			.withIndex('by_team', (q) => q.eq('teamId', teamId))
			.collect();
		return {
			members: await Promise.all(
				members.map(async (member) => ({
					id: member._id,
					displayName: (await ctx.db.get('users', member.userId))?.displayName ?? null,
					role: member.role,
					you: member._id === membershipId,
				})),
			),
		};
	},
});

export const agentSetRole = internalMutation({
	args: {
		membershipId: v.id('memberships'),
		memberId: v.string(),
		role: v.union(v.literal('admin'), v.literal('member')),
	},
	handler: async (ctx, { membershipId, memberId, role }) => {
		const caller = await membershipOf(ctx, membershipId);
		await (role === 'admin' ? promoteMember : demoteMember)(ctx, caller, memberId);
	},
});

/** Removes a member, or leaves when it's the caller. Returns whether they left. */
export const agentRemove = internalMutation({
	args: { membershipId: v.id('memberships'), memberId: v.string(), disconnectAgents: v.boolean() },
	handler: async (ctx, { membershipId, memberId, disconnectAgents }) => {
		const caller = await membershipOf(ctx, membershipId);
		if (caller && ctx.db.normalizeId('memberships', memberId) === caller._id) {
			await leaveTeam(ctx, caller, 'agent');
			return true;
		}
		await removeTeamMember(ctx, caller, memberId, disconnectAgents, 'agent');
		return false;
	},
});

export const agentUpdateDefaults = internalMutation({
	args: { membershipId: v.id('memberships'), teamNumber: v.union(v.number(), v.null()) },
	handler: async (ctx, { membershipId, teamNumber }) =>
		updateTeamDefaults(ctx, await membershipOf(ctx, membershipId), teamNumber),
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
					...(member.role === 'member' && member.sso && { sso: true }),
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
					...(membership.role === 'member' && membership.sso && { sso: true }),
					defaults: { teamNumber: team.defaults?.teamNumber ?? null },
					epoch: team.epoch,
					secretCheck: team.secretCheck ?? null,
					canDelete: membership.role === 'admin' && onlyMember,
					canLeave: !onlyMember && (membership.role === 'member' || (await hasOtherAdmin(ctx.db, membership))),
				}
			: null;
	},
});

function robotLink(ctx: QueryCtx, robotId: string) {
	return ctx.db
		.query('robotLinks')
		.withIndex('by_robot', (q) => q.eq('robotId', robotId))
		.unique();
}

export const systemcores = query({
	args: {},
	handler: async (ctx) => {
		const member = await callerMembership(ctx);
		if (!member) return [];
		const team = await ctx.db.get('teams', member.teamId);
		const rows = [];
		for await (const link of ctx.db.query('robotLinks').withIndex('by_team', (q) => q.eq('teamId', member.teamId))) {
			const config = link.systemcore;
			if (config && team && config.epoch === team.epoch)
				rows.push({
					id: link._id,
					uploads: Boolean(config.uploads),

					hash: member.role === 'admin' ? config.hash : undefined,
				});
		}
		return rows;
	},
});

export const registerSystemcore = mutation({
	args: { linkId: v.id('robotLinks'), epoch: v.number(), hash: v.string(), relaySettings: v.bytes() },
	handler: async (ctx, { linkId, epoch, hash, relaySettings }) => {
		const member = await callerMembership(ctx);
		const link = await ctx.db.get('robotLinks', linkId);
		const team = member && (await ctx.db.get('teams', member.teamId));
		if (
			!link ||
			!team ||
			link.teamId !== team._id ||
			team.epoch !== epoch ||
			!/^[0-9a-f]{64}$/u.test(hash) ||
			relaySettings.byteLength < 284 ||
			relaySettings.byteLength > 100000
		)
			throw new ConvexError('Check the robot link and team settings.');
		// Reconnecting must not replace an admin's upload settings. A new installation needs fresh approval.
		if (link.systemcore?.hash === hash && link.systemcore.epoch === epoch) return;
		await ctx.db.patch('robotLinks', linkId, { systemcore: { hash, epoch, relay: relaySettings } });
	},
});

export const setSystemcoreUploads = mutation({
	args: {
		linkId: v.id('robotLinks'),
		epoch: v.number(),
		hash: v.string(),
		uploads: v.optional(v.bytes()),
		stored: v.optional(vConnection),
	},
	handler: async (ctx, { linkId, epoch, hash, uploads, stored }) => {
		const member = await callerMembership(ctx);
		const link = await ctx.db.get('robotLinks', linkId);
		const team = member && (await ctx.db.get('teams', member.teamId));
		const config = link?.systemcore;
		if (
			!link ||
			!team ||
			member?.role !== 'admin' ||
			link.teamId !== team._id ||
			team.epoch !== epoch ||
			config?.hash !== hash ||
			config.epoch !== epoch
		)
			throw new ConvexError('Check the robot link and admin access.');
		if (uploads) {
			const row = await getConnection(ctx.db, team._id);
			if (!row || !stored || uploads.byteLength < 284 || uploads.byteLength > 100000)
				throw new ConvexError('Connect team storage first.');
			const current = 'connection' in row ? { connection: row.connection } : { iv: row.iv, ciphertext: row.ciphertext };
			if (JSON.stringify(convexToJson(current)) !== JSON.stringify(convexToJson(stored)))
				throw new ConvexError('Team storage changed. Try again.');
		}
		await ctx.db.patch('robotLinks', linkId, { systemcore: { ...config, uploads } });
	},
});

export const linkedRobots = query({
	args: {},
	returns: v.array(v.object({ id: v.id('robotLinks'), robotId: v.string(), name: v.string() })),
	handler: async (ctx) => {
		const member = await callerMembership(ctx);
		if (!member) return [];
		const robots = [];
		for await (const link of ctx.db.query('robotLinks').withIndex('by_team', (q) => q.eq('teamId', member.teamId))) {
			robots.push({ id: link._id, robotId: link.robotId, name: link.name });
		}
		return robots;
	},
});

// A fresh subscription for each connection avoids trusting cached results after a reconnect.
export const robotStatus = query({
	args: { robotId: v.string(), membershipId: v.id('memberships'), connection: v.string() },
	returns: v.union(v.null(), v.object({ id: v.union(v.null(), v.id('robotLinks')), ours: v.boolean() })),
	handler: async (ctx, { membershipId, robotId }) => {
		const member = await callerMembership(ctx);
		if (member?._id !== membershipId) return null;
		const link = await robotLink(ctx, robotId);
		return { id: link?._id ?? null, ours: link?.teamId === member.teamId };
	},
});

function robotName(name: string) {
	const trimmed = name.trim();
	if (!trimmed || trimmed.length > 80) throw new ConvexError('Enter a robot name between 1 and 80 characters.');
	return trimmed;
}

export const linkRobot = mutation({
	args: {
		membershipId: v.id('memberships'),
		robotId: v.string(),
		name: v.string(),
		replace: v.union(v.null(), v.id('robotLinks')),
	},
	returns: v.id('robotLinks'),
	handler: async (ctx, { membershipId, robotId, name, replace }) => {
		const member = await callerMembership(ctx);
		if (member?._id !== membershipId) throw new ConvexError('Join a team to link a robot.');
		if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(robotId))
			throw new ConvexError('Invalid robot identity.');
		const link = await robotLink(ctx, robotId);
		if ((link?._id ?? null) !== replace || link?.teamId === member.teamId)
			throw new ConvexError('The robot link changed. Try again.');
		if (link) await ctx.db.delete('robotLinks', link._id);
		return ctx.db.insert('robotLinks', { robotId, teamId: member.teamId, name: robotName(name) });
	},
});

export const updateRobotLink = mutation({
	args: { id: v.id('robotLinks'), name: v.union(v.string(), v.null()) },
	returns: v.null(),
	handler: async (ctx, { id, name }) => {
		const member = await callerMembership(ctx);
		const link = await ctx.db.get('robotLinks', id);
		if (!member || member.teamId !== link?.teamId)
			throw new ConvexError('This robot is no longer linked to your team.');
		if (name === null) await ctx.db.delete('robotLinks', id);
		else await ctx.db.patch('robotLinks', id, { name: robotName(name) });
		return null;
	},
});

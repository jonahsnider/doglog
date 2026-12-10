// Agents connected to Cloud through the hosted MCP server, see the cloud-mcp spec. The MCP component keeps their OAuth
// connections, see `mcp.ts`, each for a principal this file decides: an account connection acts as the account that
// made it, on whatever team it's on, and a team connection acts as the team, noting the admin who made it so removing
// them can offer to disconnect it. Tools check the principal again on every call, see `actor`.
import { getAuthUserId } from '@convex-dev/auth/server';
import { ConvexError, v } from 'convex/values';
import { track } from './analytics';
import { components, internal } from './_generated/api';
import type { DataModel, Doc, Id } from './_generated/dataModel';
import { internalMutation, internalQuery, mutation, type MutationCtx, query, type QueryCtx } from './_generated/server';
import { mcp } from './mcp';
import { getMembership } from './teams';

/** `member` for an account's own connection, `team` for one shared by everyone on a team */
type Kind = 'member' | 'team';

export const accountPrincipal = (userId: Id<'users'>) => `user:${userId}`;
const teamPrincipal = (teamId: Id<'teams'>, membershipId: Id<'memberships'>) => `team:${teamId}:${membershipId}`;

async function callerMembership(ctx: QueryCtx) {
	const userId = await getAuthUserId(ctx);
	return userId ? getMembership(ctx.db, userId) : null;
}

/** Note the admin connecting an agent as the team, so the team's connections they made can be listed */
export const teamUserId = internalMutation({
	args: {},
	handler: async (ctx) => {
		const membership = await callerMembership(ctx);
		if (membership?.role !== 'admin') {
			throw new ConvexError('Only team admins can connect an agent as the team.');
		}
		const { teamId, _id: membershipId, userId } = membership;
		const noted = await ctx.db
			.query('teamAgentAdmins')
			.withIndex('by_team_and_membership', (q) => q.eq('teamId', teamId).eq('membershipId', membershipId))
			.unique();
		if (!noted) {
			await ctx.db.insert('teamAgentAdmins', { teamId, membershipId, userId });
		}
		return teamPrincipal(teamId, membershipId);
	},
});

/** The signed-in account, for actions, which can't read it themselves */
export const callerUserId = internalQuery({ args: {}, handler: (ctx) => getAuthUserId(ctx) });

// The consent page's functions, see Studio's Connect an agent page. Both `authorize`s are actions. An account connects
// as itself whether or not it's on a team.
export const { getAuthRequest, authorize } = mcp.api<DataModel>({
	getUserId: async (ctx): Promise<string | null> => {
		const userId = await ('db' in ctx ? getAuthUserId(ctx) : ctx.runQuery(internal.agents.callerUserId, {}));
		return userId && accountPrincipal(userId);
	},
});
export const { authorize: authorizeAsTeam } = mcp.api<DataModel>({
	getUserId: async (ctx): Promise<string | null> =>
		'db' in ctx ? null : ctx.runMutation(internal.agents.teamUserId, {}),
});

/** The hosted MCP server's URL, for Settings */
export const serverUrl = query({ args: {}, handler: () => mcp.resource });

/** Every principal a team's connections act as, with the membership that connected them */
async function teamPrincipals(ctx: QueryCtx, teamId: Id<'teams'>) {
	const admins = await ctx.db
		.query('teamAgentAdmins')
		.withIndex('by_team_and_membership', (q) => q.eq('teamId', teamId))
		.collect();
	return admins.map((admin) => ({ ...admin, principal: teamPrincipal(teamId, admin.membershipId) }));
}

/**
 * An account's connected agents, and its team's for admins, newest first. `membershipId` is who connected a team
 * connection, so removing a member can offer to disconnect the ones they made.
 */
async function listConnections(ctx: QueryCtx, userId: Id<'users'>) {
	const membership = await getMembership(ctx.db, userId);
	const principals: { principal: string; kind: Kind; membershipId: Id<'memberships'> | null; userId: Id<'users'> }[] = [
		{ principal: accountPrincipal(userId), kind: 'member', membershipId: membership?._id ?? null, userId },
	];
	if (membership?.role === 'admin') {
		for (const admin of await teamPrincipals(ctx, membership.teamId)) {
			principals.push({ ...admin, kind: 'team' });
		}
	}
	const listed = await Promise.all(
		principals.map(async ({ principal, kind, membershipId, userId: connectedById }) => {
			const grants = await ctx.runQuery(components.mcp.grants.list, { userId: principal });
			const connectedBy = (await ctx.db.get('users', connectedById))?.displayName ?? null;
			return grants.map((grant) => ({
				id: grant._id,
				kind,
				clientName: grant.name,
				membershipId,
				connectedBy,
				createdAt: grant._creationTime,
				lastUsedAt: grant.lastUsedAt ?? null,
			}));
		}),
	);
	return listed.flat().toSorted((a, b) => b.createdAt - a.createdAt);
}

/** The caller's connected agents, and the team's for admins, see `listConnections`. `null` signed out. */
export const list = query({
	args: {},
	handler: async (ctx) => {
		const userId = await getAuthUserId(ctx);
		return userId && listConnections(ctx, userId);
	},
});

/** Disconnect one of the account's agents, or one of the team's for admins */
async function disconnectConnection(ctx: MutationCtx, userId: Id<'users'> | null, id: string, kind: Kind) {
	const principals = userId && kind !== 'team' ? [accountPrincipal(userId)] : [];
	const membership = userId && (await getMembership(ctx.db, userId));
	if (membership?.role === 'admin' && kind !== 'member') {
		principals.push(...(await teamPrincipals(ctx, membership.teamId)).map(({ principal }) => principal));
	}
	for (const principal of principals) {
		if (userId && (await ctx.runMutation(components.mcp.grants.revoke, { userId: principal, grantId: id }))) {
			await track(ctx, userId, {
				event: 'cloud:agent_disconnect',
				team_id: membership?.teamId,
				connection: kind === 'team' ? 'team' : 'account',
			});
			return;
		}
	}
	throw new ConvexError('You can’t disconnect this agent.');
}

export const disconnect = mutation({
	args: { id: v.string(), kind: v.union(v.literal('member'), v.literal('team')) },
	handler: async (ctx, { id, kind }) => disconnectConnection(ctx, await getAuthUserId(ctx), id, kind),
});

async function revokeAll(ctx: MutationCtx, principal: string) {
	for (const grant of await ctx.runQuery(components.mcp.grants.list, { userId: principal })) {
		await ctx.runMutation(components.mcp.grants.revoke, { userId: principal, grantId: grant._id });
	}
}

/** Disconnect the agents a member connected as the team, when removing them */
export async function disconnectTeamConnections(ctx: MutationCtx, membership: Doc<'memberships'>) {
	await revokeAll(ctx, teamPrincipal(membership.teamId, membership._id));
}

/** Disconnect an account's own agents, when it's deleted */
export async function disconnectAccount(ctx: MutationCtx, userId: Id<'users'>) {
	await revokeAll(ctx, accountPrincipal(userId));
}

export async function deleteTeamConnections(ctx: MutationCtx, teamId: Id<'teams'>) {
	for (const admin of await teamPrincipals(ctx, teamId)) {
		await revokeAll(ctx, admin.principal);
		await ctx.db.delete('teamAgentAdmins', admin._id);
	}
}

/**
 * What a connection acts as, checked on every call, since an account's team and role change. Throws when the
 * connection can't act anymore. Principals from before account connections, `member:<id>`, can't.
 */
export const actor = internalQuery({
	args: { principal: v.string() },
	handler: async (ctx, { principal }) => {
		const [kind, first, second] = principal.split(':');
		const ended = new ConvexError('This connection to DogLog Cloud ended. Ask the user to connect you again.');
		const describeTeam = (team: Doc<'teams'>) => ({
			id: team._id,
			name: team.name,
			epoch: team.epoch,
			encrypted: team.secretCheck !== undefined,
		});
		if (kind === 'user') {
			const userId = ctx.db.normalizeId('users', first ?? '');
			const user = userId && (await ctx.db.get('users', userId));
			if (!user) {
				throw ended;
			}
			const membership = await getMembership(ctx.db, user._id);
			const team = membership && (await ctx.db.get('teams', membership.teamId));
			return {
				principal,
				connection: 'account' as const,
				userId: user._id,
				displayName: user.displayName ?? null,
				membership: membership && team ? { id: membership._id, role: membership.role } : null,
				team: membership && team ? describeTeam(team) : null,
			};
		}
		const teamId = kind === 'team' && second !== undefined ? ctx.db.normalizeId('teams', first ?? '') : null;
		const team = teamId && (await ctx.db.get('teams', teamId));
		if (!team) {
			throw ended;
		}
		return { principal, connection: 'team' as const, team: describeTeam(team) };
	},
});

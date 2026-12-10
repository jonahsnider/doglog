// Agents connected to a team through the hosted MCP server, see the cloud-mcp spec. The MCP component keeps their OAuth
// connections, see `mcp.ts`, each for a principal this file decides: a member connection acts as one membership, so
// it ends with it, and a team connection acts as the team, noting the admin who made it so removing them can offer
// to disconnect it. Tools check the principal again on every call, see `actor`.
import { getAuthUserId } from '@convex-dev/auth/server';
import { ConvexError, v } from 'convex/values';
import { components, internal } from './_generated/api';
import type { DataModel, Id } from './_generated/dataModel';
import {
	type ActionCtx,
	internalMutation,
	internalQuery,
	mutation,
	type MutationCtx,
	query,
	type QueryCtx,
} from './_generated/server';
import { mcp } from './mcp';
import { getMembership } from './teams';

type Kind = 'member' | 'team';

const memberPrincipal = (membershipId: Id<'memberships'>) => `member:${membershipId}`;
const teamPrincipal = (teamId: Id<'teams'>, membershipId: Id<'memberships'>) => `team:${teamId}:${membershipId}`;

async function callerMembership(ctx: QueryCtx) {
	const userId = await getAuthUserId(ctx);
	return userId ? getMembership(ctx.db, userId) : null;
}

export const getCallerMembership = internalQuery({ args: {}, handler: callerMembership });

/** Connect as the signed-in member */
async function memberUserId(ctx: QueryCtx | MutationCtx | ActionCtx): Promise<string | null> {
	const membership =
		'db' in ctx ? await callerMembership(ctx) : await ctx.runQuery(internal.agents.getCallerMembership, {});
	return membership && memberPrincipal(membership._id);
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

// The consent page's functions, see Studio's Connect an agent page. Both `authorize`s are actions.
export const { getAuthRequest, authorize } = mcp.api<DataModel>({ getUserId: memberUserId });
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
 * The caller's connected agents, and the team's for admins, newest first. `null` outside a team. `membershipId` is
 * who connected it, so removing a member can offer to disconnect the team connections they made.
 */
export const list = query({
	args: {},
	handler: async (ctx) => {
		const membership = await callerMembership(ctx);
		if (!membership) {
			return null;
		}
		const principals: { principal: string; kind: Kind; membershipId: Id<'memberships'>; userId: Id<'users'> }[] = [
			{ ...membership, principal: memberPrincipal(membership._id), kind: 'member', membershipId: membership._id },
		];
		if (membership.role === 'admin') {
			for (const admin of await teamPrincipals(ctx, membership.teamId)) {
				principals.push({ ...admin, kind: 'team' });
			}
		}
		const listed = await Promise.all(
			principals.map(async ({ principal, kind, membershipId, userId }) => {
				const grants = await ctx.runQuery(components.mcp.grants.list, { userId: principal });
				const connectedBy = (await ctx.db.get('users', userId))?.displayName ?? null;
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
	},
});

/** Disconnect one of the caller's agents, or one of the team's for admins */
export const disconnect = mutation({
	args: { id: v.string(), kind: v.union(v.literal('member'), v.literal('team')) },
	handler: async (ctx, { id, kind }) => {
		const membership = await callerMembership(ctx);
		if (!membership || (kind === 'team' && membership.role !== 'admin')) {
			throw new ConvexError('You can’t disconnect this agent.');
		}
		const principals =
			kind === 'member'
				? [memberPrincipal(membership._id)]
				: (await teamPrincipals(ctx, membership.teamId)).map(({ principal }) => principal);
		for (const principal of principals) {
			if (await ctx.runMutation(components.mcp.grants.revoke, { userId: principal, grantId: id })) {
				return;
			}
		}
		throw new ConvexError('You can’t disconnect this agent.');
	},
});

async function revokeAll(ctx: MutationCtx, principal: string) {
	for (const grant of await ctx.runQuery(components.mcp.grants.list, { userId: principal })) {
		await ctx.runMutation(components.mcp.grants.revoke, { userId: principal, grantId: grant._id });
	}
}

/** Disconnect a membership's agents when it ends, and with `teamToo`, the agents it connected as the team */
export async function disconnectMembership(
	ctx: MutationCtx,
	membership: { _id: Id<'memberships'>; teamId: Id<'teams'> },
	teamToo: boolean,
) {
	await revokeAll(ctx, memberPrincipal(membership._id));
	if (teamToo) {
		await revokeAll(ctx, teamPrincipal(membership.teamId, membership._id));
	}
}

export async function deleteTeamConnections(ctx: MutationCtx, teamId: Id<'teams'>) {
	for (const admin of await teamPrincipals(ctx, teamId)) {
		await revokeAll(ctx, admin.principal);
		await ctx.db.delete('teamAgentAdmins', admin._id);
	}
}

/**
 * What a connection acts as, checked on every call, since a member connection ends with its membership. Throws when
 * the connection can't act anymore.
 */
export const actor = internalQuery({
	args: { principal: v.string() },
	handler: async (ctx, { principal }) => {
		const [kind, first, second] = principal.split(':');
		let teamId: Id<'teams'> | null = null;
		if (kind === 'member') {
			const membershipId = ctx.db.normalizeId('memberships', first ?? '');
			teamId = (membershipId && (await ctx.db.get('memberships', membershipId))?.teamId) ?? null;
		} else if (kind === 'team' && second !== undefined) {
			teamId = ctx.db.normalizeId('teams', first ?? '');
		}
		const team = teamId && (await ctx.db.get('teams', teamId));
		if (!team) {
			throw new ConvexError('This connection to DogLog Cloud ended. Ask the user to connect you again.');
		}
		return {
			teamId: team._id,
			teamName: team.name,
			kind: kind as Kind,
			epoch: team.epoch,
			encrypted: team.secretCheck !== undefined,
		};
	},
});

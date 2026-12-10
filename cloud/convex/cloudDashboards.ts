// A team's Cloud dashboards. Convex keeps which dashboards each team shares, and vouches for members' connections to the
// object that stores each dashboard's updates, see `cloud/worker/durable-objects/dashboard-sync.ts`.
import { getAuthUserId } from '@convex-dev/auth/server';
import { ConvexError, v } from 'convex/values';
import { track } from './analytics';
import { signToken, verifyToken } from '../worker/dashboard-sync/tokens';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import {
	type DatabaseReader,
	internalAction,
	internalMutation,
	internalQuery,
	mutation,
	type MutationCtx,
	query,
	type QueryCtx,
} from './_generated/server';
import { callDashboardSync, syncConfig } from './dashboardSync';
import { getMembership } from './teams';

const maxNotifyAttempts = 8;

async function getCallerMembership(ctx: QueryCtx) {
	const userId = await getAuthUserId(ctx);
	return userId ? getMembership(ctx.db, userId) : null;
}

function getDashboard(db: DatabaseReader, teamId: Id<'teams'>, dashboardId: string) {
	return db
		.query('cloudDashboards')
		.withIndex('by_team_and_dashboard', (q) => q.eq('teamId', teamId).eq('dashboardId', dashboardId))
		.unique();
}

async function getTeamDashboardIds(db: DatabaseReader, teamId: Id<'teams'>) {
	const dashboards = await db
		.query('cloudDashboards')
		.withIndex('by_team_and_dashboard', (q) => q.eq('teamId', teamId))
		.collect();
	return dashboards.map(({ dashboardId }) => dashboardId);
}

/** A link preview exposes only the team name, without reading dashboard updates or account information. */
export const linkPreview = query({
	args: { dashboardId: v.string() },
	handler: async (ctx, { dashboardId }) => {
		if (!/^[0-9A-Za-z]{16}$/u.test(dashboardId)) {
			return null;
		}
		const dashboards = await ctx.db
			.query('cloudDashboards')
			.withIndex('by_dashboard', (q) => q.eq('dashboardId', dashboardId))
			.take(2);
		// IDs are generated randomly, but must not show the wrong team if there's a collision.
		const dashboard = dashboards.length === 1 ? dashboards[0] : undefined;
		const team = dashboard ? await ctx.db.get('teams', dashboard.teamId) : null;
		return team ? { name: team.name } : null;
	},
});

export const list = query({
	args: {},
	handler: async (ctx) => {
		const membership = await getCallerMembership(ctx);
		if (!membership) {
			return null;
		}
		const dashboards = await ctx.db
			.query('cloudDashboards')
			.withIndex('by_team_and_dashboard', (q) => q.eq('teamId', membership.teamId))
			.collect();
		return dashboards.map(({ dashboardId }) => ({ dashboardId }));
	},
});

/** The team's dashboards, for an agent's command, see `mcp.ts` */
export const teamDashboardIds = internalQuery({
	args: { teamId: v.id('teams') },
	handler: (ctx, { teamId }) => getTeamDashboardIds(ctx.db, teamId),
});

/** Share dashboards an agent created, unless the team's end-to-end encryption changed since, see `mcp.ts` */
export const addForAgent = internalMutation({
	args: { teamId: v.id('teams'), epoch: v.number(), dashboardIds: v.array(v.string()) },
	handler: async (ctx, { teamId, epoch, dashboardIds }) => {
		if ((await ctx.db.get('teams', teamId))?.epoch !== epoch) {
			throw new ConvexError("The team's end-to-end encryption changed. Try again.");
		}
		for (const dashboardId of dashboardIds) {
			if (!(await getDashboard(ctx.db, teamId, dashboardId))) {
				await ctx.db.insert('cloudDashboards', { teamId, dashboardId });
			}
		}
	},
});

export async function checkUpload(ctx: MutationCtx, membershipId: Id<'memberships'>, epoch: number) {
	const membership = await getCallerMembership(ctx);
	// Edits made under an ended membership are rejected, even if the account rejoined since
	if (membership?._id !== membershipId) {
		throw new ConvexError('You’re no longer on the team these edits were made in.');
	}
	const team = await ctx.db.get('teams', membership.teamId);
	// Edits made before end-to-end encryption was turned on or off, or its secret replaced, are rejected too
	if (team?.epoch !== epoch) {
		throw new ConvexError('Your team’s end-to-end encryption changed. Try again.');
	}
	return { team, membership };
}

/**
 * A ticket to sync a team dashboard, sharing the dashboard if it's new. Like an upload, it's refused under an ended
 * membership or an earlier epoch. Studio gets a new one before it expires, see `cloud-sync.ts`.
 */
export const connect = mutation({
	args: { membershipId: v.id('memberships'), epoch: v.number(), dashboardId: v.string() },
	handler: async (ctx, { membershipId, epoch, dashboardId }) => {
		if (dashboardId.length === 0 || dashboardId.length > 64) {
			throw new ConvexError('Invalid dashboard.');
		}
		const { team, membership } = await checkUpload(ctx, membershipId, epoch);
		// The dashboard's row only changes when it's shared or deleted, so `list` doesn't rerun for every edit
		if (!(await getDashboard(ctx.db, team._id, dashboardId))) {
			await ctx.db.insert('cloudDashboards', { teamId: team._id, dashboardId });
			await track(ctx, membership.userId, { event: 'cloud:dashboard_share', team_id: team._id, source: 'studio' });
		}
		const { url, secret } = syncConfig();
		const { token: ticket, expires } = await signToken(secret, 'ticket', {
			teamId: team._id,
			dashboardId,
			membershipId,
			epoch,
			encrypted: team.secretCheck !== undefined,
			admin: membership.role === 'admin',
		});
		return { url: `${url}/dashboard-sync/${encodeURIComponent(dashboardId)}`, ticket, expires };
	},
});

/**
 * Check that every one of the team's dashboards staged a snapshot for its next epoch, see `teams.setEncryption`. The
 * dashboards swap them in once Convex hands out tickets for that epoch, so no edit is lost.
 */
export async function checkReceipts(ctx: MutationCtx, team: Doc<'teams'>, receipts: string[]) {
	const { secret } = syncConfig();
	// Expired receipts are refused, since a dashboard only keeps a staged snapshot until its receipt expires
	const staged = await Promise.all(receipts.map((receipt) => verifyToken(secret, 'receipt', receipt)));
	const dashboardIds = new Set(await getTeamDashboardIds(ctx.db, team._id));
	const stagedIds = new Set(
		staged.map((receipt) =>
			receipt?.teamId === team._id && receipt.epoch === team.epoch + 1 ? receipt.dashboardId : undefined,
		),
	);
	if (stagedIds.size !== dashboardIds.size || ![...dashboardIds].every((id) => stagedIds.has(id))) {
		throw new ConvexError('Your team’s dashboards changed. Try again.');
	}
}

type SyncChange = { type: 'revoke'; membershipId: string } | { type: 'delete'; before: number };

/** Tell the team's dashboards about a change, ex. a member leaving. Retried, since this is outside the transaction. */
export async function notifyDashboards(
	ctx: MutationCtx,
	teamId: Id<'teams'>,
	dashboardIds: string[],
	change: SyncChange,
) {
	if (dashboardIds.length > 0) {
		await ctx.scheduler.runAfter(0, internal.cloudDashboards.notify, { teamId, dashboardIds, change, attempt: 0 });
	}
}

/** Close a former member's connections to the team's dashboards, see the shared-dashboards spec's remove a member */
export async function revokeDashboardAccess(ctx: MutationCtx, membership: Doc<'memberships'>) {
	await notifyDashboards(ctx, membership.teamId, await getTeamDashboardIds(ctx.db, membership.teamId), {
		type: 'revoke',
		membershipId: membership._id,
	});
}

/** Delete the team's dashboards stored before epoch `before`. A copy uploaded under a later epoch stays. */
export async function deleteTeamDashboards(ctx: MutationCtx, teamId: Id<'teams'>, before: number) {
	const dashboardIds = await getTeamDashboardIds(ctx.db, teamId);
	for await (const dashboard of ctx.db
		.query('cloudDashboards')
		.withIndex('by_team_and_dashboard', (q) => q.eq('teamId', teamId))) {
		await ctx.db.delete('cloudDashboards', dashboard._id);
	}
	await notifyDashboards(ctx, teamId, dashboardIds, { type: 'delete', before });
}

export const notify = internalAction({
	args: {
		teamId: v.id('teams'),
		dashboardIds: v.array(v.string()),
		change: v.union(
			v.object({ type: v.literal('revoke'), membershipId: v.string() }),
			v.object({ type: v.literal('delete'), before: v.number() }),
		),
		attempt: v.number(),
	},
	handler: async (ctx, { teamId, dashboardIds, change, attempt }) => {
		try {
			await (change.type === 'revoke'
				? callDashboardSync('revoke', { teamId, dashboardIds, membershipId: change.membershipId })
				: callDashboardSync('delete', { teamId, dashboardIds, before: change.before }));
		} catch (error) {
			// A connection that isn't closed still ends when its ticket expires
			if (attempt + 1 >= maxNotifyAttempts) {
				throw error;
			}
			await ctx.scheduler.runAfter(1000 * 2 ** attempt, internal.cloudDashboards.notify, {
				teamId,
				dashboardIds,
				change,
				attempt: attempt + 1,
			});
		}
	},
});

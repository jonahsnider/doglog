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

function teamDashboards(db: DatabaseReader, teamId: Id<'teams'>) {
	return db
		.query('cloudDashboards')
		.withIndex('by_team_and_dashboard', (q) => q.eq('teamId', teamId))
		.collect();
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
	handler: async (ctx, { teamId }) => {
		const rows = await teamDashboards(ctx.db, teamId);
		return {
			dashboardIds: rows.map((row) => row.dashboardId),
			migrate: rows.filter((row) => row.teamStorage !== true).map((row) => row.dashboardId),
		};
	},
});

/** Share dashboards an agent created, unless the team's end-to-end encryption changed since, see `mcp.ts` */
export const addForAgent = internalMutation({
	args: {
		teamId: v.id('teams'),
		epoch: v.number(),
		dashboardIds: v.array(v.string()),
		teamStorage: v.optional(v.boolean()),
	},
	handler: async (ctx, { teamId, epoch, dashboardIds, teamStorage }) => {
		if ((await ctx.db.get('teams', teamId))?.epoch !== epoch) {
			throw new ConvexError("The team's end-to-end encryption changed. Try again.");
		}
		for (const dashboardId of dashboardIds) {
			if (!(await getDashboard(ctx.db, teamId, dashboardId))) {
				await ctx.db.insert('cloudDashboards', { teamId, dashboardId, teamStorage });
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

// Authorize the team once. Renewals need no dashboard reads, and sharing new dashboards is batched.
export const connect = mutation({
	args: { membershipId: v.id('memberships'), epoch: v.number(), dashboardIds: v.array(v.string()) },
	handler: async (ctx, { membershipId, epoch, dashboardIds }) => {
		const { team, membership } = await checkUpload(ctx, membershipId, epoch);
		const dashboards: { id: string; migrate: boolean }[] = [];
		if (dashboardIds.length > 0) {
			const rows = await teamDashboards(ctx.db, team._id);
			const known = new Map(rows.map((row) => [row.dashboardId, row]));
			for (const id of new Set(dashboardIds)) {
				if (id.length === 0 || id.length > 64) throw new ConvexError('Invalid dashboard.');
				const row = known.get(id);
				if (!row) {
					await ctx.db.insert('cloudDashboards', { teamId: team._id, dashboardId: id, teamStorage: true });
					await track(ctx, membership.userId, { event: 'cloud:dashboard_share', team_id: team._id, source: 'studio' });
				}
				dashboards.push({ id, migrate: row !== undefined && row.teamStorage !== true });
			}
		}
		const { url, secret } = syncConfig();
		const { token: ticket, expires } = await signToken(secret, 'team', {
			teamId: team._id,
			membershipId,
			epoch,
			encrypted: team.secretCheck !== undefined,
			admin: membership.role === 'admin',
		});
		const directory =
			dashboards.length > 0
				? (await signToken(secret, 'directory', { teamId: team._id, epoch, dashboards })).token
				: undefined;
		return { url: `${url}/dashboard-sync/team`, ticket, expires, directory };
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
	const dashboardIds = new Set((await teamDashboards(ctx.db, team._id)).map((row) => row.dashboardId));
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
	await ctx.scheduler.runAfter(0, internal.cloudDashboards.notify, { teamId, dashboardIds, change, attempt: 0 });
}

/** Close a former member's connections to the team's dashboards, see the shared-dashboards spec's remove a member */
export async function revokeDashboardAccess(ctx: MutationCtx, membership: Doc<'memberships'>) {
	await notifyDashboards(
		ctx,
		membership.teamId,
		(await teamDashboards(ctx.db, membership.teamId))
			.filter((row) => row.teamStorage !== true)
			.map((row) => row.dashboardId),
		{
			type: 'revoke',
			membershipId: membership._id,
		},
	);
}

/** Delete the team's dashboards stored before epoch `before`. A copy uploaded under a later epoch stays. */
export async function deleteTeamDashboards(ctx: MutationCtx, teamId: Id<'teams'>, before: number) {
	const rows = await teamDashboards(ctx.db, teamId);
	const dashboardIds = rows.filter((row) => row.teamStorage !== true).map((row) => row.dashboardId);
	for (const row of rows) await ctx.db.delete('cloudDashboards', row._id);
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

// Include inactive teams. A cursor only advances after every Worker call in this page succeeds.
export const migrationPage = internalQuery({
	args: { cursor: v.union(v.null(), v.string()) },
	handler: async (ctx, { cursor }) => {
		const batch = await ctx.db.query('cloudDashboards').paginate({ cursor, numItems: 10 });
		const rows = await Promise.all(
			batch.page
				.filter((row) => row.teamStorage !== true)
				.map(async ({ teamId, dashboardId }) => {
					const team = await ctx.db.get('teams', teamId);
					if (!team) throw new Error('Missing team for dashboard migration.');
					return { teamId, dashboardId, epoch: team.epoch };
				}),
		);
		return { rows, next: batch.isDone ? null : batch.continueCursor };
	},
});

export const backfill = internalAction({
	args: { cursor: v.optional(v.string()), apply: v.optional(v.boolean()) },
	handler: async (
		ctx,
		{ cursor, apply = false },
	): Promise<{ checked: number; pending: number; next: string | null }> => {
		const { rows, next } = await ctx.runQuery(internal.cloudDashboards.migrationPage, { cursor: cursor ?? null });
		const results = await Promise.all(rows.map((row) => callDashboardSync('backfill', { ...row, apply })));
		return { checked: rows.length, pending: results.filter((result) => !result.complete).length, next };
	},
});

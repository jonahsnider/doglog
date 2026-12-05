import { getAuthUserId } from '@convex-dev/auth/server';
import { ConvexError, v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { type DatabaseReader, mutation, type MutationCtx, query, type QueryCtx } from './_generated/server';
import { getMembership } from './teams';

// Leaves room under Convex's 1 MiB document limit
export const maxUpdateLength = 900_000;
const maxReplaced = 1000;
const pullLimit = 100;
/** Ask for a snapshot once this many updates have built up since the last one */
const compactAfter = 50;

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
		return dashboards.map(({ dashboardId, seq }) => ({ dashboardId, seq }));
	},
});

// Updates after `after` in order, a page at a time. Studio advances `after` as it imports them.
export const pull = query({
	args: { dashboardId: v.string(), after: v.number() },
	handler: async (ctx, { dashboardId, after }) => {
		const membership = await getCallerMembership(ctx);
		const dashboard = membership ? await getDashboard(ctx.db, membership.teamId, dashboardId) : null;
		if (!dashboard) {
			return null;
		}
		const updates = await ctx.db
			.query('dashboardUpdates')
			.withIndex('by_dashboard_and_seq', (q) => q.eq('dashboardId', dashboard._id).gt('seq', after))
			.take(pullLimit);
		return updates.map(({ seq, iv, data }) => ({ seq, iv: iv ?? null, data }));
	},
});

/** Whether an update is encrypted exactly when the team uses end-to-end encryption, and fits in a document */
export function checkUpdate(team: Doc<'teams'>, iv: ArrayBuffer | undefined, data: ArrayBuffer) {
	const encrypted = team.secretCheck !== undefined;
	if (data.byteLength > maxUpdateLength || (iv === undefined ? encrypted : !encrypted || iv.byteLength !== 12)) {
		throw new ConvexError('Invalid dashboard update.');
	}
}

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
	return team;
}

/**
 * Add an update to a team dashboard, sharing the dashboard if it's new. A snapshot sets `replacesThrough` to the last
 * update it includes, and the updates it replaces are deleted, which keeps dashboards small.
 *
 * Returns the update's seq, and whether enough updates have built up that the device should replace them with a
 * snapshot. Only devices that upload are asked, so a team's other devices don't all compact at once.
 */
export const push = mutation({
	args: {
		membershipId: v.id('memberships'),
		epoch: v.number(),
		dashboardId: v.string(),
		iv: v.optional(v.bytes()),
		data: v.bytes(),
		replacesThrough: v.optional(v.number()),
	},
	handler: async (ctx, { membershipId, epoch, dashboardId, iv, data, replacesThrough }) => {
		if (dashboardId.length === 0 || dashboardId.length > 64) {
			throw new ConvexError('Invalid dashboard update.');
		}
		const team = await checkUpload(ctx, membershipId, epoch);
		checkUpdate(team, iv, data);
		const teamId = team._id;
		const existing = await getDashboard(ctx.db, teamId, dashboardId);
		const previous = existing?.seq ?? 0;
		const seq = previous + 1;
		const id = existing?._id ?? (await ctx.db.insert('cloudDashboards', { teamId, dashboardId, seq }));
		let compacted = false;
		if (replacesThrough !== undefined) {
			const replaced = await ctx.db
				.query('dashboardUpdates')
				.withIndex('by_dashboard_and_seq', (q) => q.eq('dashboardId', id).lte('seq', replacesThrough))
				.take(maxReplaced + 1);
			await Promise.all(replaced.slice(0, maxReplaced).map((update) => ctx.db.delete('dashboardUpdates', update._id)));
			// Only a snapshot that includes every earlier update can stand in for them
			compacted = replacesThrough === previous && replaced.length <= maxReplaced;
		}
		await ctx.db.patch('cloudDashboards', id, compacted ? { seq, compactedSeq: seq } : { seq });
		await ctx.db.insert('dashboardUpdates', { dashboardId: id, seq, iv, data });
		const compactedSeq = compacted ? seq : (existing?.compactedSeq ?? 0);
		return { seq, compact: seq - compactedSeq >= compactAfter };
	},
});

/**
 * Replace each of the team's dashboards with one snapshot, ex. encrypted with a new team secret. `replacements` must
 * cover every dashboard at its latest update, so no edit is lost.
 */
export async function replaceTeamDashboards(
	ctx: MutationCtx,
	team: Doc<'teams'>,
	replacements: { dashboardId: string; seq: number; iv?: ArrayBuffer; data: ArrayBuffer }[],
) {
	const dashboards = await ctx.db
		.query('cloudDashboards')
		.withIndex('by_team_and_dashboard', (q) => q.eq('teamId', team._id))
		.collect();
	const byId = new Map(replacements.map((replacement) => [replacement.dashboardId, replacement]));
	if (
		byId.size !== dashboards.length ||
		dashboards.some(({ dashboardId, seq }) => byId.get(dashboardId)?.seq !== seq)
	) {
		throw new ConvexError('Your team’s dashboards changed. Try again.');
	}
	for (const dashboard of dashboards) {
		const { iv, data } = byId.get(dashboard.dashboardId)!;
		checkUpdate(team, iv, data);
		const updates = ctx.db
			.query('dashboardUpdates')
			.withIndex('by_dashboard_and_seq', (q) => q.eq('dashboardId', dashboard._id));
		for await (const update of updates) {
			await ctx.db.delete('dashboardUpdates', update._id);
		}
		const seq = dashboard.seq + 1;
		await ctx.db.patch('cloudDashboards', dashboard._id, { seq, compactedSeq: seq });
		await ctx.db.insert('dashboardUpdates', { dashboardId: dashboard._id, seq, iv, data });
	}
}

export async function deleteTeamDashboards(ctx: MutationCtx, teamId: Id<'teams'>) {
	const dashboards = ctx.db.query('cloudDashboards').withIndex('by_team_and_dashboard', (q) => q.eq('teamId', teamId));
	for await (const dashboard of dashboards) {
		const updates = ctx.db
			.query('dashboardUpdates')
			.withIndex('by_dashboard_and_seq', (q) => q.eq('dashboardId', dashboard._id));
		for await (const update of updates) {
			await ctx.db.delete('dashboardUpdates', update._id);
		}
		await ctx.db.delete('cloudDashboards', dashboard._id);
	}
}

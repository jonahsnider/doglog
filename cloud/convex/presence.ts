// Which of the team's Cloud dashboards each Studio window is viewing, see the shared-dashboards spec's presence. Each
// window keeps one row up to date while it views a Cloud dashboard, and deletes it when it stops. A window that closes
// without saying so stops refreshing its row, which is deleted once it expires. No history is kept, but analytics record
// how long each view lasted once it ends.
import { getAuthUserId } from '@convex-dev/auth/server';
import { ConvexError, v } from 'convex/values';
import { track } from './analytics';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { internalMutation, mutation, type MutationCtx, query } from './_generated/server';
import { getMembership } from './teams';

/** Studio refreshes its row well before this, see `studio/src/cloud/cloud-presence.ts` */
const presenceTtl = 70_000;
const maxDataLength = 4096;
const maxListed = 200;

/** Record a window's view of a dashboard once it ends, at `end`, the last time the window was seen viewing it */
async function endView(ctx: MutationCtx, row: Doc<'presence'>, end: number) {
	if (row.viewedSince !== undefined) {
		await track(ctx, row.userId, {
			event: 'cloud:dashboard_view',
			team_id: row.teamId,
			duration_seconds: Math.max(0, Math.round((end - row.viewedSince) / 1000)),
		});
	}
}

/** Every window viewing one of the caller's team's Cloud dashboards, including the caller's own */
export const list = query({
	args: {},
	handler: async (ctx) => {
		const userId = await getAuthUserId(ctx);
		const membership = userId ? await getMembership(ctx.db, userId) : null;
		const team = membership ? await ctx.db.get('teams', membership.teamId) : null;
		if (!team) {
			return null;
		}
		const rows = await ctx.db
			.query('presence')
			.withIndex('by_team', (q) => q.eq('teamId', team._id))
			.take(maxListed);
		const members = new Map<Id<'users'>, boolean>();
		const present = [];
		for (const row of rows) {
			let member = members.get(row.userId);
			if (member === undefined) {
				// Accounts that left or were removed disappear right away, before their rows expire
				member = (await getMembership(ctx.db, row.userId))?.teamId === team._id;
				members.set(row.userId, member);
			}
			// Presence from before end-to-end encryption changed can't be read anymore
			if (member && row.epoch === team.epoch) {
				const { dashboardId, sessionId, iv, data } = row;
				present.push({ dashboardId, userId: row.userId, sessionId, iv: iv ?? null, data });
			}
		}
		return present;
	},
});

/**
 * Set what a window shows others, and keep it from expiring. Returns `false` without saving it if the dashboard isn't
 * in Cloud yet, ex. right after it's shared.
 */
export const update = mutation({
	args: {
		sessionId: v.string(),
		dashboardId: v.string(),
		epoch: v.number(),
		iv: v.optional(v.bytes()),
		data: v.bytes(),
	},
	handler: async (ctx, { sessionId, dashboardId, epoch, iv, data }) => {
		const userId = await getAuthUserId(ctx);
		const membership = userId ? await getMembership(ctx.db, userId) : null;
		const team = membership ? await ctx.db.get('teams', membership.teamId) : null;
		if (!userId || !team) {
			throw new ConvexError('You’re no longer on a team.');
		}
		if (team.epoch !== epoch) {
			throw new ConvexError('Your team’s end-to-end encryption changed. Try again.');
		}
		const encrypted = team.secretCheck !== undefined;
		if (
			sessionId.length === 0 ||
			sessionId.length > 64 ||
			data.byteLength > maxDataLength ||
			(iv === undefined ? encrypted : !encrypted || iv.byteLength !== 12)
		) {
			throw new ConvexError('Invalid presence.');
		}
		const dashboard = await ctx.db
			.query('cloudDashboards')
			.withIndex('by_team_and_dashboard', (q) => q.eq('teamId', team._id).eq('dashboardId', dashboardId))
			.unique();
		if (!dashboard) {
			return false;
		}

		const existing = await ctx.db
			.query('presence')
			.withIndex('by_session', (q) => q.eq('sessionId', sessionId))
			.unique();
		if (existing && existing.userId !== userId) {
			throw new ConvexError('Invalid presence.');
		}
		const now = Date.now();
		const live = existing !== null && existing.expiresAt > now;
		const sameView = live && existing.dashboardId === dashboardId && existing.teamId === team._id;
		if (existing && !sameView) {
			await endView(ctx, existing, live ? now : existing.expiresAt - presenceTtl);
		}
		const row = {
			teamId: team._id,
			dashboardId,
			userId,
			sessionId,
			epoch,
			iv,
			data,
			expiresAt: now + presenceTtl,
			viewedSince: sameView ? existing.viewedSince : now,
		};
		if (existing) {
			await ctx.db.replace('presence', existing._id, row);
		} else {
			const id = await ctx.db.insert('presence', row);
			await ctx.scheduler.runAfter(presenceTtl, internal.presence.expire, { id });
		}
		return true;
	},
});

/** Stop showing a window to others, ex. when it closes or leaves a Cloud dashboard */
export const leave = mutation({
	args: { sessionId: v.string() },
	handler: async (ctx, { sessionId }) => {
		const userId = await getAuthUserId(ctx);
		const existing = await ctx.db
			.query('presence')
			.withIndex('by_session', (q) => q.eq('sessionId', sessionId))
			.unique();
		if (existing && existing.userId === userId) {
			await endView(ctx, existing, Date.now());
			await ctx.db.delete('presence', existing._id);
		}
	},
});

/** Delete a window's row once it stops being refreshed. One of these is scheduled per row at a time. */
export const expire = internalMutation({
	args: { id: v.id('presence') },
	handler: async (ctx, { id }) => {
		const row = await ctx.db.get('presence', id);
		if (!row) {
			return;
		}
		if (row.expiresAt > Date.now()) {
			await ctx.scheduler.runAt(row.expiresAt, internal.presence.expire, { id });
		} else {
			await endView(ctx, row, row.expiresAt - presenceTtl);
			await ctx.db.delete('presence', id);
		}
	},
});

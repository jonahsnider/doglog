// Copies each dashboard's updates from Convex to the dashboard sync Worker with their seqs, so devices resume where they
// were, then deletes them. Run before releasing a Studio that syncs through the Worker, so it doesn't upload to an empty
// dashboard first. Removed once it runs in production, along with the `dashboardUpdates` table.
import { ConvexError, v } from 'convex/values';
import { internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { internalAction, internalMutation, internalQuery } from './_generated/server';
import { concatUint8Arrays, uint8ArrayToBase64 } from 'uint8array-extras';
import { callDashboardSync } from './cloudDashboards';

// Annotated, since the action's type would depend on itself
interface DashboardsPage {
	page: { id: Id<'cloudDashboards'>; teamId: Id<'teams'>; dashboardId: string; epoch: number }[];
	isDone: boolean;
	continueCursor: string;
}

/** Updates per request. Each is at most 900 KB, so a batch stays under Convex's read limit. */
const batchSize = 8;

export const dashboardsPage = internalQuery({
	args: { cursor: v.union(v.string(), v.null()) },
	handler: async (ctx, { cursor }) => {
		const result = await ctx.db.query('cloudDashboards').paginate({ cursor, numItems: 50 });
		return {
			...result,
			page: await Promise.all(
				result.page.map(async ({ _id, teamId, dashboardId }) => ({
					id: _id,
					teamId,
					dashboardId,
					epoch: (await ctx.db.get('teams', teamId))?.epoch ?? 0,
				})),
			),
		};
	},
});

export const updatesAfter = internalQuery({
	args: { dashboard: v.id('cloudDashboards'), after: v.number() },
	handler: async (ctx, { dashboard, after }) =>
		(
			await ctx.db
				.query('dashboardUpdates')
				.withIndex('by_dashboard_and_seq', (q) => q.eq('dashboardId', dashboard).gt('seq', after))
				.take(batchSize)
		).map(({ seq, iv, data }) => ({ seq, iv, data })),
});

export const deleteUpdates = internalMutation({
	args: { dashboard: v.id('cloudDashboards') },
	handler: async (ctx, { dashboard }) => {
		const updates = await ctx.db
			.query('dashboardUpdates')
			.withIndex('by_dashboard_and_seq', (q) => q.eq('dashboardId', dashboard))
			.take(500);
		await Promise.all(updates.map(({ _id }) => ctx.db.delete('dashboardUpdates', _id)));
		return updates.length;
	},
});

export const moveDashboardUpdates = internalAction({
	args: {},
	handler: async (ctx) => {
		let cursor: string | null = null;
		for (;;) {
			// oxlint-disable-next-line no-await-in-loop -- Each page starts after the last
			const { page, isDone, continueCursor }: DashboardsPage = await ctx.runQuery(internal.migrations.dashboardsPage, {
				cursor,
			});
			for (const { id, teamId, dashboardId, epoch } of page) {
				let after = 0;
				for (;;) {
					// oxlint-disable-next-line no-await-in-loop
					const updates = await ctx.runQuery(internal.migrations.updatesAfter, { dashboard: id, after });
					if (updates.length === 0) {
						break;
					}
					// oxlint-disable-next-line no-await-in-loop
					const { imported } = await callDashboardSync('import', {
						teamId,
						dashboardId,
						epoch,
						// The Worker stores an update's IV before its ciphertext
						updates: updates.map(({ seq, iv, data }) => ({
							seq,
							data: uint8ArrayToBase64(
								concatUint8Arrays([new Uint8Array(iv ?? new ArrayBuffer(0)), new Uint8Array(data)]),
							),
						})),
					});
					if (!imported) {
						throw new ConvexError(`Dashboard ${dashboardId} is already stored under another epoch.`);
					}
					after = updates.at(-1)!.seq;
				}
				// oxlint-disable-next-line no-await-in-loop
				while ((await ctx.runMutation(internal.migrations.deleteUpdates, { dashboard: id })) > 0) {
					// Deleted a page at a time
				}
			}
			if (isDone) {
				return;
			}
			cursor = continueCursor;
		}
	},
});

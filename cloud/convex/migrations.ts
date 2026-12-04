// Moves teams from account keys to the team secret with end-to-end encryption off. Cloud can't read data encrypted
// with an account's team key, so it's replaced with a member device's copies: the storage connection, and a snapshot of
// each dashboard at its current seq, so devices that already pulled it don't download or upload it again. Removed once
// it runs in production, with `schemaValidation: false` in the schema.
import { ConvexError, v } from 'convex/values';
import type { Doc, TableNames } from './_generated/dataModel';
import { internalMutation } from './_generated/server';

const encryptedTables = [
	'dashboardUpdates',
	'cloudDashboards',
	'storageConnections',
	'teamKeys',
	'pendingJoins',
	'pairings',
];

export const removeAccountKeys = internalMutation({
	args: {
		storage: v.array(v.object({ teamId: v.id('teams'), connection: v.string() })),
		dashboards: v.array(v.object({ dashboardId: v.string(), data: v.bytes() })),
	},
	handler: async (ctx, { storage, dashboards }) => {
		const existing = new Map(
			(await ctx.db.query('cloudDashboards').collect()).map((dashboard) => [dashboard.dashboardId, dashboard]),
		);
		if (dashboards.length !== existing.size || dashboards.some(({ dashboardId }) => !existing.has(dashboardId))) {
			throw new ConvexError('Every Cloud dashboard needs a snapshot.');
		}
		for (const table of encryptedTables as TableNames[]) {
			for (const { _id } of await ctx.db.query(table).collect()) {
				await ctx.db.delete(table, _id);
			}
		}
		for (const { _id } of await ctx.db.query('teams').collect()) {
			await ctx.db.patch('teams', _id, { epoch: 0, keyVersion: undefined, rotationPending: undefined } as Partial<
				Doc<'teams'>
			>);
		}
		for (const { _id } of await ctx.db.query('users').collect()) {
			await ctx.db.patch('users', _id, { encryptionKey: undefined } as Partial<Doc<'users'>>);
		}
		for (const connection of storage) {
			await ctx.db.insert('storageConnections', connection);
		}
		for (const { dashboardId, data } of dashboards) {
			const { teamId, seq } = existing.get(dashboardId)!;
			const id = await ctx.db.insert('cloudDashboards', { teamId, dashboardId, seq, compactedSeq: seq });
			await ctx.db.insert('dashboardUpdates', { dashboardId: id, seq, data });
		}
	},
});

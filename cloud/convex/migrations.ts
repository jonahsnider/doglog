// Removes the sequence counters `cloudDashboards` used to keep, now that they come from each dashboard's updates.
// Removed once it runs in production, along with the fields in the schema.
import { internalMutation } from './_generated/server';

export const removeDashboardSeqs = internalMutation({
	args: {},
	handler: async (ctx) => {
		for await (const dashboard of ctx.db.query('cloudDashboards')) {
			if (dashboard.seq !== undefined || dashboard.compactedSeq !== undefined) {
				await ctx.db.patch('cloudDashboards', dashboard._id, { seq: undefined, compactedSeq: undefined });
			}
		}
	},
});

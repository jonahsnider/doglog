import { v } from 'convex/values';
import { internalMutation, query, type QueryCtx } from './_generated/server';
import { releaseChannel } from './schema';
import type { Doc } from './_generated/dataModel';

function release(ctx: QueryCtx, channel: Doc<'releases'>['channel']) {
	return ctx.db
		.query('releases')
		.withIndex('by_channel', (q) => q.eq('channel', channel))
		.unique();
}

export const latest = query({
	args: { channel: releaseChannel },
	returns: v.union(v.string(), v.null()),
	handler: async (ctx, { channel }) => (await release(ctx, channel))?.version ?? null,
});

export const publish = internalMutation({
	args: { channel: releaseChannel, version: v.string() },
	returns: v.null(),
	handler: async (ctx, { channel, version }) => {
		const current = await release(ctx, channel);
		if (!current) {
			await ctx.db.insert('releases', { channel, version });
		} else if (current.version !== version) {
			await ctx.db.patch(current._id, { version });
		}
	},
});

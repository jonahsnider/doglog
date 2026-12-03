// The team's API key, which members' Studios write to `.doglog/api-key` in the team's storage, see the cloud-api spec.
// Studio makes the key and Cloud only keeps its hash. A new key works once Studio confirms it's in storage, which
// replaces the old one, so tools that read the key from storage keep working.
import { getAuthUserId } from '@convex-dev/auth/server';
import { ConvexError, v } from 'convex/values';
import type { Id } from './_generated/dataModel';
import { internalQuery, mutation, type MutationCtx, query, type QueryCtx } from './_generated/server';
import { getMembership } from './teams';

/** How long a device has to write a new key to storage before another device may start over */
const pendingTimeout = 2 * 60 * 1000;

async function getCallerTeam(ctx: QueryCtx) {
	const userId = await getAuthUserId(ctx);
	const membership = userId ? await getMembership(ctx.db, userId) : null;
	return membership ? ctx.db.get('teams', membership.teamId) : null;
}

async function hasStorage(ctx: QueryCtx, teamId: Id<'teams'>) {
	const connection = await ctx.db
		.query('storageConnections')
		.withIndex('by_team', (q) => q.eq('teamId', teamId))
		.first();
	return connection !== null;
}

function teamKeys(ctx: QueryCtx, teamId: Id<'teams'>) {
	return ctx.db
		.query('apiKeys')
		.withIndex('by_team', (q) => q.eq('teamId', teamId))
		.collect();
}

/** Whether the caller's Studio should write a new API key to the team's storage */
export const needed = query({
	args: {},
	handler: async (ctx) => {
		const team = await getCallerTeam(ctx);
		if (!team || !(await hasStorage(ctx, team._id))) {
			return false;
		}
		const keys = await teamKeys(ctx, team._id);
		return team.apiKeyNeeded === true || !keys.some((key) => key.pending === undefined);
	},
});

/** Start replacing the team's API key with one whose SHA-256 hash, in hex, is `hash`. Returns its ID to confirm. */
export const propose = mutation({
	args: { hash: v.string() },
	handler: async (ctx, { hash }) => {
		const team = await getCallerTeam(ctx);
		if (!team || !(await hasStorage(ctx, team._id))) {
			throw new ConvexError('Your team doesn’t have storage.');
		}
		if (!/^[0-9a-f]{64}$/u.test(hash)) {
			throw new ConvexError('Invalid key.');
		}
		const now = Date.now();
		for (const key of await teamKeys(ctx, team._id)) {
			if (key.pending !== undefined) {
				if (now - key.pending < pendingTimeout) {
					throw new ConvexError('Another device is saving the team’s API key.');
				}
				await ctx.db.delete('apiKeys', key._id);
			}
		}
		return ctx.db.insert('apiKeys', { teamId: team._id, hash, pending: now });
	},
});

/** The proposed key is in storage, so it replaces the team's API key */
export const confirm = mutation({
	args: { id: v.id('apiKeys') },
	handler: async (ctx, { id }) => {
		const team = await getCallerTeam(ctx);
		const proposed = await ctx.db.get('apiKeys', id);
		if (!team || proposed?.teamId !== team._id || proposed.pending === undefined) {
			throw new ConvexError('The team’s API key changed. Try again.');
		}
		for (const key of await teamKeys(ctx, team._id)) {
			if (key._id !== id) {
				await ctx.db.delete('apiKeys', key._id);
			}
		}
		await ctx.db.patch('apiKeys', id, { pending: undefined });
		if (team.apiKeyNeeded) {
			await ctx.db.patch('teams', team._id, { apiKeyNeeded: undefined });
		}
	},
});

/** The team whose current API key has this hash, `null` for any other */
export const teamForHash = internalQuery({
	args: { hash: v.string() },
	handler: async (ctx, { hash }) => {
		const key = await ctx.db
			.query('apiKeys')
			.withIndex('by_hash', (q) => q.eq('hash', hash))
			.first();
		return key && key.pending === undefined ? key.teamId : null;
	},
});

/** The team's API key must be replaced, ex. after removing a member who could read it from storage */
export async function replaceApiKey(ctx: MutationCtx, teamId: Id<'teams'>) {
	await ctx.db.patch('teams', teamId, { apiKeyNeeded: true });
}

/** Delete the team's API keys, ex. when its storage is disconnected */
export async function deleteApiKeys(ctx: MutationCtx, teamId: Id<'teams'>) {
	for (const key of await teamKeys(ctx, teamId)) {
		await ctx.db.delete('apiKeys', key._id);
	}
	const team = await ctx.db.get('teams', teamId);
	if (team?.apiKeyNeeded) {
		await ctx.db.patch('teams', teamId, { apiKeyNeeded: undefined });
	}
}

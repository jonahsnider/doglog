import { getAuthUserId } from '@convex-dev/auth/server';
import { ConvexError, v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import {
	type DatabaseReader,
	internalQuery,
	mutation,
	type MutationCtx,
	query,
	type QueryCtx,
} from './_generated/server';
import { deleteApiKeys, replaceApiKey } from './apiKeys';
import { getMembership } from './teams';

// A connection is a few hundred bytes of JSON, a private key for SFTP a few KB
const maxConnectionLength = 64_000;

async function getCaller(ctx: QueryCtx) {
	const userId = await getAuthUserId(ctx);
	const membership = userId ? await getMembership(ctx.db, userId) : null;
	const team = membership ? await ctx.db.get('teams', membership.teamId) : null;
	return membership && team ? { membership, team } : null;
}

function getConnection(db: DatabaseReader, teamId: Id<'teams'>) {
	return db
		.query('storageConnections')
		.withIndex('by_team', (q) => q.eq('teamId', teamId))
		.unique();
}

/** A connection as JSON, or encrypted with the team secret with end-to-end encryption, see the team-secret spec */
export const vConnection = v.union(
	v.object({ connection: v.string() }),
	v.object({ iv: v.bytes(), ciphertext: v.bytes() }),
);

export type StoredConnection = typeof vConnection.type;

/** Whether a connection is encrypted exactly when the team uses end-to-end encryption, and isn't too big */
export function checkConnection(team: Doc<'teams'>, stored: StoredConnection) {
	const encrypted = team.secretCheck !== undefined;
	const valid =
		'connection' in stored
			? !encrypted && stored.connection.length > 0 && stored.connection.length <= maxConnectionLength
			: encrypted &&
				stored.iv.byteLength === 12 &&
				stored.ciphertext.byteLength > 0 &&
				stored.ciphertext.byteLength <= maxConnectionLength;
	if (!valid) {
		throw new ConvexError('Invalid storage connection.');
	}
}

/** Replace the team's connection with the same one encoded another way, ex. encrypted with a new team secret */
export async function replaceConnection(ctx: MutationCtx, team: Doc<'teams'>, stored: StoredConnection | undefined) {
	const existing = await getConnection(ctx.db, team._id);
	if (!existing) {
		return;
	}
	if (!stored) {
		throw new ConvexError('Your team’s storage changed. Try again.');
	}
	checkConnection(team, stored);
	await ctx.db.replace('storageConnections', existing._id, { teamId: team._id, ...stored });
}

/** The team's storage connection, `null` without one or outside a team */
export const get = query({
	args: {},
	handler: async (ctx) => {
		const caller = await getCaller(ctx);
		const existing = caller ? await getConnection(ctx.db, caller.team._id) : null;
		if (!existing) {
			return null;
		}
		return 'connection' in existing
			? { connection: existing.connection }
			: { iv: existing.iv, ciphertext: existing.ciphertext };
	},
});

/** Set up or replace the team's storage connection. Admins only. */
export const save = mutation({
	args: { epoch: v.number(), stored: vConnection },
	handler: async (ctx, { epoch, stored }) => {
		const caller = await getCaller(ctx);
		if (caller?.membership.role !== 'admin') {
			throw new ConvexError('Only team admins can change the team’s storage.');
		}
		const { team } = caller;
		if (team.epoch !== epoch) {
			throw new ConvexError('Your team’s end-to-end encryption changed. Try again.');
		}
		checkConnection(team, stored);
		const existing = await getConnection(ctx.db, team._id);
		if (existing) {
			await ctx.db.replace('storageConnections', existing._id, { teamId: team._id, ...stored });
			// Whoever could read the old credentials could read the API key in storage
			await replaceApiKey(ctx, team._id);
		} else {
			await ctx.db.insert('storageConnections', { teamId: team._id, ...stored });
		}
	},
});

/** Disconnect the team's storage, which doesn't change anything in the storage or the team's runs. Admins only. */
export const remove = mutation({
	args: {},
	handler: async (ctx) => {
		const caller = await getCaller(ctx);
		if (caller?.membership.role !== 'admin') {
			throw new ConvexError('Only team admins can change the team’s storage.');
		}
		await deleteTeamStorage(ctx, caller.team._id);
	},
});

export async function deleteTeamStorage(ctx: MutationCtx, teamId: Id<'teams'>) {
	const existing = await getConnection(ctx.db, teamId);
	if (existing) {
		await ctx.db.delete('storageConnections', existing._id);
	}
	await deleteApiKeys(ctx, teamId);
}

/** The team's storage connection as JSON for signing download links, `null` without one or when it's encrypted */
export const agentConnection = internalQuery({
	args: { teamId: v.id('teams') },
	handler: async (ctx, { teamId }) => {
		const existing = await getConnection(ctx.db, teamId);
		return existing && 'connection' in existing ? existing.connection : null;
	},
});

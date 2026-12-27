import { getAuthUserId } from '@convex-dev/auth/server';
import { ConvexError, v } from 'convex/values';
import { type Source, track } from './analytics';
import { storageConnection } from '@doglog/dashboards/agent/cloud-commands';
import type { Doc, Id } from './_generated/dataModel';
import {
	type DatabaseReader,
	internalMutation,
	internalQuery,
	mutation,
	type MutationCtx,
	query,
	type QueryCtx,
} from './_generated/server';
import { deleteApiKeys } from './apiKeys';
import { getMembership } from './teams';

// A connection is a few hundred bytes of JSON, a private key for SFTP a few KB
const maxConnectionLength = 64_000;

async function getCaller(ctx: QueryCtx) {
	const userId = await getAuthUserId(ctx);
	const membership = userId ? await getMembership(ctx.db, userId) : null;
	const team = membership ? await ctx.db.get('teams', membership.teamId) : null;
	return membership && team ? { membership, team } : null;
}

export function getConnection(db: DatabaseReader, teamId: Id<'teams'>) {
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

/** The provider of a connection Cloud can read, for analytics */
function storageProvider(stored: StoredConnection) {
	if (!('connection' in stored)) {
		return undefined;
	}
	try {
		const connection = storageConnection.parse(JSON.parse(stored.connection));
		return connection.kind === 's3' ? connection.provider : 'sftp';
	} catch {
		return undefined;
	}
}

async function stopRobotUploads(ctx: MutationCtx, teamId: Id<'teams'>) {
	for await (const link of ctx.db.query('robotLinks').withIndex('by_team', (q) => q.eq('teamId', teamId))) {
		const config = link.systemcore;
		if (config?.uploads)
			await ctx.db.patch('robotLinks', link._id, {
				systemcore: { hash: config.hash, epoch: config.epoch, relay: config.relay },
			});
	}
}

async function saveConnection(
	ctx: MutationCtx,
	caller: { membership: Doc<'memberships'>; team: Doc<'teams'> } | null,
	epoch: number,
	stored: StoredConnection,
	source: Source,
) {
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
		await stopRobotUploads(ctx, team._id);
		await deleteApiKeys(ctx, team._id);
	} else {
		await ctx.db.insert('storageConnections', { teamId: team._id, ...stored });
		await track(ctx, caller.membership.userId, {
			event: 'cloud:storage_connect',
			team_id: team._id,
			source,
			is_encrypted: !('connection' in stored),
			storage_provider: storageProvider(stored),
		});
	}
}

async function removeConnection(ctx: MutationCtx, caller: { membership: Doc<'memberships'> } | null, source: Source) {
	if (caller?.membership.role !== 'admin') {
		throw new ConvexError('Only team admins can change the team’s storage.');
	}
	const { teamId, userId } = caller.membership;
	if (await getConnection(ctx.db, teamId)) {
		await track(ctx, userId, { event: 'cloud:storage_disconnect', team_id: teamId, source });
	}
	await deleteTeamStorage(ctx, teamId);
}

/** Set up or replace the team's storage connection. Admins only. */
export const save = mutation({
	args: { epoch: v.number(), stored: vConnection },
	handler: async (ctx, { epoch, stored }) => saveConnection(ctx, await getCaller(ctx), epoch, stored, 'studio'),
});

/** Disconnect the team's storage, which doesn't change anything in the storage or the team's runs. Admins only. */
export const remove = mutation({
	args: {},
	handler: async (ctx) => removeConnection(ctx, await getCaller(ctx), 'studio'),
});

/** The caller an agent acts as, from the membership it had when it called */
async function agentCaller(ctx: QueryCtx, membershipId: Id<'memberships'>) {
	const membership = await ctx.db.get('memberships', membershipId);
	const team = membership && (await ctx.db.get('teams', membership.teamId));
	return membership && team ? { membership, team } : null;
}

/** `save` for an agent, with the connection as JSON, since Cloud can only keep it readable, see the cloud-mcp spec */
export const agentSave = internalMutation({
	args: { membershipId: v.id('memberships'), connection: v.string() },
	handler: async (ctx, { membershipId, connection }) => {
		const caller = await agentCaller(ctx, membershipId);
		if (caller && caller.team.secretCheck !== undefined) {
			throw new ConvexError('The team uses end-to-end encryption, so only Studio can change its storage connection.');
		}
		await saveConnection(ctx, caller, caller?.team.epoch ?? 0, { connection }, 'agent');
	},
});

export const agentRemove = internalMutation({
	args: { membershipId: v.id('memberships') },
	handler: async (ctx, { membershipId }) => removeConnection(ctx, await agentCaller(ctx, membershipId), 'agent'),
});

export async function deleteTeamStorage(ctx: MutationCtx, teamId: Id<'teams'>) {
	const existing = await getConnection(ctx.db, teamId);
	if (existing) {
		await ctx.db.delete('storageConnections', existing._id);
	}
	await stopRobotUploads(ctx, teamId);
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

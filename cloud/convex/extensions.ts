import { ConvexError, v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { type DatabaseReader, mutation, type MutationCtx, query } from './_generated/server';
import { checkUpload, getCallerMembership } from './cloudDashboards';
import { getConnection } from './storage';

type Extension = Pick<Doc<'extensions'>, 'key' | 'revision' | 'iv' | 'data'>;

function checkExtension(team: Doc<'teams'>, { key, revision, iv, data }: Extension) {
	if (
		!/^[a-f0-9]{64}$/u.test(key) ||
		!/^[a-zA-Z0-9]{16}$/u.test(revision) ||
		data.byteLength === 0 ||
		data.byteLength > 4096 ||
		(team.secretCheck === undefined ? iv !== undefined : iv?.byteLength !== 12)
	) {
		throw new ConvexError('Invalid extension metadata.');
	}
}

function teamExtensions(db: DatabaseReader, teamId: Id<'teams'>) {
	return db.query('extensions').withIndex('by_team_and_key', (q) => q.eq('teamId', teamId));
}

export const list = query({
	args: {},
	handler: async (ctx) => {
		const membership = await getCallerMembership(ctx);
		if (!membership) {
			return null;
		}
		const rows = await teamExtensions(ctx.db, membership.teamId).collect();
		return rows.map(({ key, revision, iv, data }) => ({ key, revision, iv: iv ?? null, data }));
	},
});

const edit = { membershipId: v.id('memberships'), epoch: v.number(), key: v.string() };

async function current(ctx: MutationCtx, teamId: Id<'teams'>, key: string, revision: string | null) {
	const existing = await ctx.db
		.query('extensions')
		.withIndex('by_team_and_key', (q) => q.eq('teamId', teamId).eq('key', key))
		.unique();
	if ((existing?.revision ?? null) !== revision) {
		throw new ConvexError('Your team changed this extension. Try again.');
	}
	return existing;
}

export const publish = mutation({
	args: {
		...edit,
		previous: v.union(v.string(), v.null()),
		revision: v.string(),
		iv: v.optional(v.bytes()),
		data: v.bytes(),
	},
	handler: async (ctx, { membershipId, epoch, previous, ...extension }) => {
		const { team } = await checkUpload(ctx, membershipId, epoch);
		if (!(await getConnection(ctx.db, team._id))) {
			throw new ConvexError('Connect team storage to publish extensions.');
		}
		checkExtension(team, extension);
		const existing = await current(ctx, team._id, extension.key, previous);
		if (existing) {
			if (extension.revision === previous) {
				throw new ConvexError('Choose a new extension revision.');
			}
			await ctx.db.replace('extensions', existing._id, { teamId: team._id, ...extension });
		} else {
			await ctx.db.insert('extensions', { teamId: team._id, ...extension });
		}
	},
});

export const remove = mutation({
	args: { ...edit, revision: v.string() },
	handler: async (ctx, { membershipId, epoch, key, revision }) => {
		const { team } = await checkUpload(ctx, membershipId, epoch);
		const existing = await current(ctx, team._id, key, revision);
		if (existing) {
			await ctx.db.delete('extensions', existing._id);
		}
	},
});

// Re-encoding metadata changes the epoch. The files in team storage keep their revisions.
export async function replaceTeamExtensions(ctx: MutationCtx, team: Doc<'teams'>, replacements: Extension[]) {
	const rows = await teamExtensions(ctx.db, team._id).collect();
	const byKey = new Map(replacements.map((item) => [item.key, item]));
	if (rows.length !== replacements.length || rows.some((row) => byKey.get(row.key)?.revision !== row.revision)) {
		throw new ConvexError('Your team’s extensions changed. Try again.');
	}
	for (const row of rows) {
		const replacement = byKey.get(row.key)!;
		checkExtension(team, replacement);
		await ctx.db.patch('extensions', row._id, { iv: replacement.iv, data: replacement.data });
	}
}

export async function deleteTeamExtensions(ctx: MutationCtx, teamId: Id<'teams'>) {
	for await (const row of teamExtensions(ctx.db, teamId)) {
		await ctx.db.delete('extensions', row._id);
	}
}

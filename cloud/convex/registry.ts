import { v, ConvexError } from 'convex/values';
import { gt } from 'semver';
import { env, internalMutation, internalQuery, query, type DatabaseReader } from './_generated/server';
import type { Doc, Id } from './_generated/dataModel';
import { getCallerMembership } from './cloudDashboards';

function find(db: DatabaseReader, id: string) {
	return db
		.query('registry')
		.withIndex('by_manifest_id', (q) => q.eq('id', id))
		.unique();
}

function grantFor(db: DatabaseReader, teamId: Id<'teams'>, extensionId: Id<'registry'>) {
	return db
		.query('registryGrants')
		.withIndex('by_team_extension', (q) => q.eq('teamId', teamId).eq('extensionId', extensionId))
		.unique();
}

function grants(db: DatabaseReader, extensionId: Id<'registry'>) {
	return db.query('registryGrants').withIndex('by_extension', (q) => q.eq('extensionId', extensionId));
}

function describe({ id, name, version, studioVersion, hash, updatedAt }: Doc<'registry'>) {
	return { id, name, version, studioVersion, hash, updatedAt };
}

export const assigned = query({
	args: {},
	handler: async (ctx) => {
		const member = await getCallerMembership(ctx);
		if (!member) return null;
		const items = [];
		for await (const grant of ctx.db
			.query('registryGrants')
			.withIndex('by_team_extension', (q) => q.eq('teamId', member.teamId))) {
			const extension = await ctx.db.get('registry', grant.extensionId);
			if (extension) items.push(describe(extension));
		}
		return { membershipId: member._id, site: env.CONVEX_SITE_URL, items };
	},
});

export const authorize = internalQuery({
	args: { id: v.string(), hash: v.string() },
	handler: async (ctx, { id, hash }) => {
		const member = await getCallerMembership(ctx);
		if (!member) return null;
		const item = await find(ctx.db, id);
		if (!item || item.hash !== hash || !(await grantFor(ctx.db, member.teamId, item._id))) return null;
		return item.storageId;
	},
});

export const list = internalQuery({
	args: {},
	handler: async (ctx) => (await ctx.db.query('registry').collect()).map(describe),
});

export const info = internalQuery({
	args: { id: v.string() },
	handler: async (ctx, { id }) => {
		const item = await find(ctx.db, id);
		if (!item) throw new ConvexError('Unknown extension.');
		return { ...describe(item), teams: (await grants(ctx.db, item._id).collect()).map((g) => g.teamId) };
	},
});

export const upload = internalMutation({
	args: {},
	handler: (ctx) => ctx.storage.generateUploadUrl(),
});

export const publish = internalMutation({
	args: {
		id: v.string(),
		name: v.string(),
		version: v.string(),
		studioVersion: v.string(),
		hash: v.string(),
		storageId: v.id('_storage'),
		force: v.boolean(),
	},
	handler: async (ctx, { force, ...item }) => {
		const previous = await find(ctx.db, item.id);
		const file = await ctx.db.system.get('_storage', item.storageId);
		if (!file || file.size > 50 * 1024 * 1024 || file.sha256 !== item.hash) {
			return { error: 'Check the uploaded file size and SHA-256.' };
		}
		if (previous && (previous.hash === item.hash || (!force && !gt(item.version, previous.version)))) {
			if (item.storageId !== previous.storageId) await ctx.storage.delete(item.storageId);
			return previous.hash === item.hash ? { changed: false } : { error: 'Increase the version or use --force.' };
		}
		const row = { ...item, updatedAt: Date.now() };
		if (previous) {
			await ctx.db.replace('registry', previous._id, row);
			await ctx.storage.delete(previous.storageId);
		} else {
			await ctx.db.insert('registry', row);
		}
		return { changed: true };
	},
});

export const enroll = internalMutation({
	args: { id: v.string(), teamId: v.id('teams'), grant: v.boolean() },
	handler: async (ctx, { id, teamId, grant }) => {
		const item = await find(ctx.db, id);
		if (!item || !(await ctx.db.get('teams', teamId))) throw new ConvexError('Unknown extension or team.');
		const existing = await grantFor(ctx.db, teamId, item._id);
		if (grant && !existing) await ctx.db.insert('registryGrants', { teamId, extensionId: item._id });
		if (!grant && existing) await ctx.db.delete('registryGrants', existing._id);
		return { changed: grant !== Boolean(existing) };
	},
});

export const remove = internalMutation({
	args: { id: v.string() },
	handler: async (ctx, { id }) => {
		const item = await find(ctx.db, id);
		if (!item) throw new ConvexError('Unknown extension.');
		for await (const grant of grants(ctx.db, item._id)) await ctx.db.delete('registryGrants', grant._id);
		await ctx.db.delete('registry', item._id);
		await ctx.storage.delete(item.storageId);
		return { changed: true };
	},
});

import { getAuthUserId } from '@convex-dev/auth/server';
import { ConvexError, v } from 'convex/values';
import { signToken, verifyToken } from '../worker/dashboard-sync/tokens';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { env, internalMutation, mutation, query, type QueryCtx, type MutationCtx } from './_generated/server';
import { syncConfig } from './dashboardSync';
import { getMembership } from './teams';

const ttl = 30_000;
const retryWindow = 60 * 60 * 1000;
const participant = { peer: v.string(), id: v.id('relayConnections') };
const unavailable = () => new ConvexError('This Relay connection is no longer available.');

async function teamFor(ctx: QueryCtx, membershipId: Id<'memberships'>) {
	const member = await ctx.db.get('memberships', membershipId);
	return member && member.userId === (await getAuthUserId(ctx)) ? ctx.db.get('teams', member.teamId) : null;
}

function findPeer(ctx: QueryCtx, peer: string) {
	return ctx.db
		.query('relayPeers')
		.withIndex('by_peer', (q) => q.eq('peer', peer))
		.unique();
}

async function active(ctx: QueryCtx, row: Doc<'relayPeers'> | null, team: Doc<'teams'>) {
	if (!row || row.expiresAt <= Date.now() || row.teamId !== team._id || row.epoch !== team.epoch) return null;
	const member = await ctx.db.get('memberships', row.membershipId);
	if (member?.teamId !== team._id) return null;
	return { ...row, userId: member.userId };
}

async function name(ctx: QueryCtx, userId: Id<'users'>) {
	return (await ctx.db.get('users', userId))?.displayName ?? 'Unnamed account';
}

function providing(ctx: QueryCtx, peer: string) {
	return ctx.db
		.query('relayConnections')
		.withIndex('by_provider', (q) => q.eq('provider', peer))
		.collect();
}

function viewing(ctx: QueryCtx, peer: string) {
	return ctx.db
		.query('relayConnections')
		.withIndex('by_viewer', (q) => q.eq('viewer', peer))
		.collect();
}

async function removePeer(ctx: MutationCtx, row: Doc<'relayPeers'>) {
	for (const c of [...(await providing(ctx, row.peer)), ...(await viewing(ctx, row.peer))])
		await ctx.db.delete('relayConnections', c._id);
	await ctx.db.delete('relayPeers', row._id);
}

export const heartbeat = mutation({
	args: {
		membershipId: v.id('memberships'),
		peer: v.string(),
		epoch: v.number(),
		version: v.number(),
		linkId: v.optional(v.id('robotLinks')),
	},
	handler: async (ctx, args) => {
		const { membershipId, peer, epoch, version, linkId } = args;
		const team = await teamFor(ctx, membershipId);
		if (!team || team.epoch !== epoch || !peer || peer.length > 64 || !Number.isSafeInteger(version))
			throw unavailable();
		if (linkId) {
			const link = await ctx.db.get('robotLinks', linkId);
			if (link?.teamId !== team._id || link.relayEnabled === false) throw unavailable();
		}
		const old = await findPeer(ctx, peer);
		const expiresAt = Date.now() + ttl;
		if (old) {
			if (old.membershipId !== membershipId && old.expiresAt > Date.now()) throw unavailable();
			// Never revive a negotiation after a lapse or protocol change.
			if (old.epoch === epoch && old.version === version && old.expiresAt > Date.now()) {
				if (old.linkId !== linkId) {
					for (const c of await providing(ctx, peer)) await ctx.db.delete('relayConnections', c._id);
				}
				await ctx.db.patch('relayPeers', old._id, { expiresAt, linkId });
				return;
			}
			await removePeer(ctx, old);
		}
		const id = await ctx.db.insert('relayPeers', { ...args, teamId: team._id, expiresAt });
		await ctx.scheduler.runAt(expiresAt, internal.relay.expire, { id });
	},
});

export const expire = internalMutation({
	args: { id: v.id('relayPeers') },
	handler: async (ctx, { id }) => {
		const row = await ctx.db.get('relayPeers', id);
		if (!row) return;
		if (row.expiresAt > Date.now()) await ctx.scheduler.runAt(row.expiresAt, internal.relay.expire, { id });
		else await removePeer(ctx, row);
	},
});

export const leave = mutation({
	args: { peer: v.string() },
	handler: async (ctx, { peer }) => {
		const row = await findPeer(ctx, peer);
		if (row && (await teamFor(ctx, row.membershipId))) await removePeer(ctx, row);
	},
});

export const setEnabled = mutation({
	args: { linkId: v.id('robotLinks'), enabled: v.boolean() },
	handler: async (ctx, { linkId, enabled }) => {
		const userId = await getAuthUserId(ctx);
		const member = userId && (await getMembership(ctx.db, userId));
		const link = await ctx.db.get('robotLinks', linkId);
		if (!link || member?.teamId !== link.teamId) throw unavailable();
		await ctx.db.patch('robotLinks', linkId, { relayEnabled: enabled });
		if (!enabled) {
			for await (const c of ctx.db.query('relayConnections').withIndex('by_link', (q) => q.eq('linkId', linkId)))
				await ctx.db.delete('relayConnections', c._id);
			for await (const p of ctx.db.query('relayPeers').withIndex('by_team', (q) => q.eq('teamId', link.teamId))) {
				if (p.linkId === linkId) await ctx.db.patch('relayPeers', p._id, { linkId: undefined });
			}
		}
	},
});

export const directory = query({
	args: { membershipId: v.id('memberships') },
	handler: async (ctx, { membershipId }) => {
		const team = await teamFor(ctx, membershipId);
		if (!team) return [];
		const peers = new Map<string, { name: string; version: number; linkId?: Id<'robotLinks'> }>();
		for await (const row of ctx.db.query('relayPeers').withIndex('by_team', (q) => q.eq('teamId', team._id))) {
			const p = await active(ctx, row, team);
			if (p) peers.set(p.peer, { name: await name(ctx, p.userId), version: p.version, linkId: p.linkId });
		}
		const robots = [];
		for await (const link of ctx.db.query('robotLinks').withIndex('by_team', (q) => q.eq('teamId', team._id))) {
			const enabled = link.relayEnabled !== false;
			const viewers: string[] = [];
			const providers = [];
			if (enabled) {
				for (const [id, p] of peers) {
					if (p.linkId !== link._id) continue;
					let load = 0;
					for (const c of await providing(ctx, id)) {
						const viewer = peers.get(c.viewer);
						if (!viewer || c.linkId !== link._id) continue;
						load++;
						if (c.connected) viewers.push(viewer.name);
					}
					providers.push({ id, name: p.name, version: p.version, load });
				}
			}
			robots.push({ id: link._id, robotId: link.robotId, name: link.name, enabled, providers, viewers });
		}
		return robots;
	},
});

async function pair(
	ctx: QueryCtx,
	{ linkId, provider, viewer }: Pick<Doc<'relayConnections'>, 'linkId' | 'provider' | 'viewer'>,
) {
	const link = await ctx.db.get('robotLinks', linkId);
	if (!link || link.relayEnabled === false || provider === viewer) return null;
	const team = await ctx.db.get('teams', link.teamId);
	if (!team) return null;
	const source = await active(ctx, await findPeer(ctx, provider), team);
	const target = await active(ctx, await findPeer(ctx, viewer), team);
	if (!source || !target || source.linkId !== linkId || source.version !== target.version) return null;
	return { source, target };
}

export const connections = query({
	args: { membershipId: v.id('memberships'), peer: v.string() },
	handler: async (ctx, { membershipId, peer }) => {
		if (!(await teamFor(ctx, membershipId)) || (await findPeer(ctx, peer))?.membershipId !== membershipId) return [];
		const rows = [];
		for (const c of [...(await providing(ctx, peer)), ...(await viewing(ctx, peer))]) {
			const peers = await pair(ctx, c);
			if (!peers) continue;
			const { _id: id, linkId, provider, viewer, offer, answer, turn, accepted, connected } = c;
			rows.push({
				id,
				linkId,
				provider,
				viewer,
				offer,
				answer,
				turn,
				accepted,
				connected,
				providerName: await name(ctx, peers.source.userId),
				viewerName: await name(ctx, peers.target.userId),
			});
		}
		return rows;
	},
});

export const request = mutation({
	args: { peer: v.string(), linkId: v.id('robotLinks'), provider: v.string(), session: v.string() },
	handler: async (ctx, { peer: viewer, linkId, provider, session }) => {
		const peers = await pair(ctx, { linkId, provider, viewer });
		if (!peers || peers.target.userId !== (await getAuthUserId(ctx)) || !session || session.length > 64)
			throw unavailable();
		for (const c of await viewing(ctx, viewer)) {
			if (c.session === session && c.provider === provider && c.linkId === linkId) return c._id;
			await ctx.db.delete('relayConnections', c._id);
		}
		return ctx.db.insert('relayConnections', {
			viewer,
			provider,
			linkId,
			session,
			accepted: false,
			turn: false,
			connected: false,
		});
	},
});

async function authorizedConnection(ctx: QueryCtx, id: Id<'relayConnections'>, peer: string, userId: string | null) {
	const c = await ctx.db.get('relayConnections', id);
	if (!c || (peer !== c.viewer && peer !== c.provider)) return null;
	const peers = await pair(ctx, c);
	if (!peers || (peer === c.viewer ? peers.target : peers.source).userId !== userId) return null;
	return c;
}

async function authorize(ctx: QueryCtx, id: Id<'relayConnections'>, peer: string, userId: string | null) {
	const c = await authorizedConnection(ctx, id, peer, userId);
	if (!c) throw unavailable();
	return c;
}

export const close = mutation({
	args: participant,
	handler: async (ctx, { peer, id }) => {
		const c = await ctx.db.get('relayConnections', id);
		if (!c) return;
		const row = await findPeer(ctx, peer);
		if (!row || (c.viewer !== peer && c.provider !== peer) || !(await teamFor(ctx, row.membershipId)))
			throw unavailable();
		await ctx.db.delete('relayConnections', id);
	},
});

async function countView(ctx: MutationCtx, session: string) {
	const existing = await ctx.db
		.query('relaySessions')
		.withIndex('by_session', (q) => q.eq('session', session))
		.unique();
	if (existing) return;
	const id = await ctx.db.insert('relaySessions', { session });
	await ctx.scheduler.runAfter(retryWindow, internal.relay.forget, { id });
	const total = await ctx.db.query('relayTotals').unique();
	if (total) await ctx.db.patch('relayTotals', total._id, { views: total.views + 1 });
	else await ctx.db.insert('relayTotals', { views: 1 });
}

export const forget = internalMutation({
	args: { id: v.id('relaySessions') },
	handler: async (ctx, { id }) => {
		const key = await ctx.db.get('relaySessions', id);
		if (!key) return;
		const live = await ctx.db
			.query('relayConnections')
			.withIndex('by_session', (q) => q.eq('session', key.session))
			.first();
		if (live) await ctx.scheduler.runAfter(retryWindow, internal.relay.forget, { id });
		else await ctx.db.delete('relaySessions', id);
	},
});

export const update = mutation({
	args: {
		...participant,
		accept: v.optional(v.boolean()),
		turn: v.optional(v.boolean()),
		offer: v.optional(v.bytes()),
		answer: v.optional(v.bytes()),
		connected: v.optional(v.boolean()),
	},
	handler: async (ctx, { peer, id, accept, turn, offer, answer, connected }) => {
		const c = await authorize(ctx, id, peer, await getAuthUserId(ctx));
		const viewer = peer === c.viewer;
		if ([accept, turn, offer, answer, connected].filter((x) => x !== undefined).length !== 1) throw unavailable();
		if (accept && !viewer && !c.accepted) {
			await ctx.db.patch('relayConnections', id, { accepted: true });
			return;
		}
		if (!c.accepted) throw unavailable();
		// The viewer renews credentials by negotiating a new channel before the old one expires.
		const fallback = !c.turn && !c.connected && c.answer !== undefined;
		const renewal = c.turn && c.connected;
		if (turn && viewer && c.offer && (fallback || renewal)) {
			await ctx.db.patch('relayConnections', id, {
				turn: true,
				connected: false,
				offer: undefined,
				answer: undefined,
				providerTicket: undefined,
				viewerTicket: undefined,
			});
			return;
		}
		if (c.connected) throw unavailable();
		if (offer?.byteLength && offer.byteLength <= 65536 && viewer && !c.offer) {
			await ctx.db.patch('relayConnections', id, { offer });
		} else if (answer?.byteLength && answer.byteLength <= 65536 && !viewer && c.offer && !c.answer) {
			await ctx.db.patch('relayConnections', id, { answer });
		} else if (connected && viewer && c.answer) {
			await ctx.db.patch('relayConnections', id, { connected: true });
			await countView(ctx, c.session);
		} else throw unavailable();
	},
});

function ticketField(c: Doc<'relayConnections'>, peer: string) {
	return c.viewer === peer ? 'viewerTicket' : 'providerTicket';
}

export const turnTicket = mutation({
	args: participant,
	handler: async (ctx, { peer, id }) => {
		const userId = await getAuthUserId(ctx);
		if (!userId) throw unavailable();
		const c = await authorize(ctx, id, peer, userId);
		if (!c.accepted || !c.turn || c.connected) throw unavailable();
		const nonce = crypto.randomUUID();
		await ctx.db.patch('relayConnections', id, { [ticketField(c, peer)]: nonce });
		const { url, secret } = syncConfig();
		const { token } = await signToken(secret, 'turn', { site: env.CONVEX_SITE_URL, id, peer, userId, nonce });
		return { url: new URL('/relay/turn', url).href, ticket: token };
	},
});
// The Worker redeems a ticket once, checking both peers again in the same transaction.
export const redeem = internalMutation({
	args: { ticket: v.string() },
	handler: async (ctx, { ticket }) => {
		const claims = await verifyToken(syncConfig().secret, 'turn', ticket);
		if (!claims || claims.site !== env.CONVEX_SITE_URL) return false;
		const id = ctx.db.normalizeId('relayConnections', claims.id);
		if (!id) return false;
		const c = await authorizedConnection(ctx, id, claims.peer, claims.userId);
		if (!c) return false;
		const field = ticketField(c, claims.peer);
		if (!c.accepted || !c.turn || c.connected || c[field] !== claims.nonce) return false;
		await ctx.db.patch('relayConnections', id, { [field]: undefined });
		return true;
	},
});

import { getAuthUserId } from '@convex-dev/auth/server';
import { ConvexError, v } from 'convex/values';
import { type Source, track } from './analytics';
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
import { getMembership } from './teams';

async function getAdmin(ctx: QueryCtx) {
	const userId = await getAuthUserId(ctx);
	const membership = userId ? await getMembership(ctx.db, userId) : null;
	return membership?.role === 'admin' ? membership : null;
}

/** For agents acting as an account, the membership it had when it called, if it's still an admin's */
async function agentAdmin(ctx: QueryCtx, membershipId: Id<'memberships'>) {
	const membership = await ctx.db.get('memberships', membershipId);
	return membership?.role === 'admin' ? membership : null;
}

export async function getInvitedTeam(db: DatabaseReader, token: string) {
	const admin = await db
		.query('memberships')
		.withIndex('by_invite_token', (q) => q.eq('inviteToken', token))
		.unique();
	return admin?.role === 'admin' ? db.get('teams', admin.teamId) : null;
}

export const getMine = query({
	args: {},
	handler: async (ctx) => (await getAdmin(ctx))?.inviteToken ?? null,
});

async function issueInvite(ctx: MutationCtx, admin: Doc<'memberships'> | null, source: Source) {
	if (admin?.role !== 'admin') {
		throw new ConvexError('Only team admins can create invite links.');
	}
	if (admin.inviteToken !== undefined) {
		return admin.inviteToken;
	}
	// The generated API types pull this server code into Studio's ES2023 type check.
	const token = (
		crypto.getRandomValues(new Uint8Array(32)) as Uint8Array & {
			toBase64(options?: { alphabet?: 'base64' | 'base64url'; omitPadding?: boolean }): string;
		}
	).toBase64({ alphabet: 'base64url', omitPadding: true });
	await ctx.db.patch('memberships', admin._id, { inviteToken: token });
	await track(ctx, admin.userId, { event: 'cloud:invite_create', team_id: admin.teamId, source });
	return token;
}

async function revokeInvite(ctx: MutationCtx, admin: Doc<'memberships'> | null) {
	if (admin?.role !== 'admin') {
		throw new ConvexError('Only team admins can revoke invite links.');
	}
	await ctx.db.patch('memberships', admin._id, { inviteToken: undefined });
}

// Joins right away, the team secret travels in the link's fragment with end-to-end encryption, see the team-secret spec
async function acceptInvite(ctx: MutationCtx, userId: Id<'users'> | null, token: string, source: Source) {
	if (!userId || !(await ctx.db.get('users', userId))) {
		throw new ConvexError('Sign in to accept a team invite.');
	}
	if (await getMembership(ctx.db, userId)) {
		throw new ConvexError('You already belong to a team.');
	}
	const team = await getInvitedTeam(ctx.db, token);
	if (!team) {
		throw new ConvexError('This team invite is no longer valid.');
	}
	await ctx.db.insert('memberships', { userId, teamId: team._id, role: 'member' });
	await track(ctx, userId, { event: 'cloud:team_join', team_id: team._id, source });
	return team._id;
}

export const issue = mutation({
	args: {},
	handler: async (ctx) => issueInvite(ctx, await getAdmin(ctx), 'studio'),
});

export const revoke = mutation({
	args: {},
	handler: async (ctx) => revokeInvite(ctx, await getAdmin(ctx)),
});

export const accept = mutation({
	args: { token: v.string() },
	handler: async (ctx, { token }) => {
		await acceptInvite(ctx, await getAuthUserId(ctx), token, 'studio');
	},
});

export const preview = query({
	args: { token: v.string() },
	handler: async (ctx, { token }) => {
		const team = await getInvitedTeam(ctx.db, token);
		return team ? { teamName: team.name } : null;
	},
});

// For agents acting as an account, see the cloud-mcp spec

export const agentGet = internalQuery({
	args: { membershipId: v.id('memberships') },
	handler: async (ctx, { membershipId }) => {
		const admin = await agentAdmin(ctx, membershipId);
		if (!admin) {
			throw new ConvexError('Only team admins can see invite links.');
		}
		return admin.inviteToken ?? null;
	},
});

export const agentIssue = internalMutation({
	args: { membershipId: v.id('memberships') },
	handler: async (ctx, { membershipId }) => issueInvite(ctx, await agentAdmin(ctx, membershipId), 'agent'),
});

export const agentRevoke = internalMutation({
	args: { membershipId: v.id('memberships') },
	handler: async (ctx, { membershipId }) => revokeInvite(ctx, await agentAdmin(ctx, membershipId)),
});

export const agentAccept = internalMutation({
	args: { userId: v.id('users'), token: v.string() },
	handler: (ctx, { userId, token }) => acceptInvite(ctx, userId, token, 'agent'),
});

// Stub for Studio installs from before team secrets, which crash without it and so can't update. Remove soon.
export const listPending = query({ args: {}, handler: () => [] });

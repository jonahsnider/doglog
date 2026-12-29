import { getAuthUserId } from '@convex-dev/auth/server';
import { ConvexError, v } from 'convex/values';
import * as oauth from 'oauth4webapi';
import { z } from 'zod';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import {
	action,
	env,
	httpAction,
	internalAction,
	internalMutation,
	internalQuery,
	query,
	mutation,
	type MutationCtx,
} from './_generated/server';
import { track } from './analytics';
import { endMembership, getMembership } from './teams';

const providers = z.record(
	z.string().regex(/^[1-9]\d*$/),
	z.object({
		teamId: z.string().min(1),
		issuer: z.url({ protocol: /^https$/ }),
		clientId: z.string().min(1),
		clientSecret: z.string().min(1),
		promptConsent: z.boolean().optional(),
	}),
);
const lifetime = 10 * 60_000;

function configuredProviders() {
	return providers.parse(JSON.parse(env.AUTH_SSO_PROVIDERS ?? '{}'));
}

export const teamNumber = query({
	args: {},
	handler: async (ctx) => {
		const userId = await getAuthUserId(ctx);
		const member = userId && (await getMembership(ctx.db, userId));
		if (member?.role !== 'member' || member.sso) {
			return null;
		}
		return Object.entries(configuredProviders()).find(([, entry]) => entry.teamId === member.teamId)?.[0] ?? null;
	},
});

function provider(number: string) {
	const config = configuredProviders();
	const entry = Object.hasOwn(config, number) ? config[number] : undefined;
	if (!entry) {
		throw new ConvexError('This team hasn’t set up SSO. Check the team number or ask an admin for an invite.');
	}
	return entry;
}

function connection(flow: Pick<Doc<'ssoFlows'>, 'number' | 'issuer' | 'teamId' | 'clientId'>) {
	const config = provider(flow.number);
	if (config.issuer !== flow.issuer || config.teamId !== flow.teamId || config.clientId !== flow.clientId) {
		throw new ConvexError('Your team’s SSO settings changed. Sign in again.');
	}
	return config;
}

async function discover(flow: Parameters<typeof connection>[0]) {
	const config = connection(flow);
	const issuer = new URL(config.issuer);
	const server = await oauth.processDiscoveryResponse(issuer, await oauth.discoveryRequest(issuer));
	if (server.issuer !== config.issuer) {
		throw new Error('Unexpected issuer');
	}
	return {
		server,
		promptConsent: config.promptConsent,
		client: { client_id: config.clientId },
		authenticate: oauth.ClientSecretBasic(config.clientSecret),
		callback: new URL('/oauth/sso/' + flow.number, env.CONVEX_SITE_URL).href,
	};
}

// Studio keeps proof on the initiating device. Only the separate state goes to the browser and issuer.
export const start = mutation({
	args: { number: v.string(), redirectTo: v.string() },
	handler: async (ctx, { number, redirectTo }) => {
		const userId = await getAuthUserId(ctx);
		if (!userId) {
			throw new ConvexError('Sign in to Cloud before joining a team.');
		}

		const url = new URL(redirectTo);
		if (url.origin !== new URL(env.STUDIO_ORIGIN).origin || url.username || url.password) {
			throw new ConvexError('Invalid return URL.');
		}

		const { issuer, teamId, clientId } = provider(number);
		const id = ctx.db.normalizeId('teams', teamId);
		if (!id || !(await ctx.db.get('teams', id))) {
			throw new ConvexError('This team no longer exists.');
		}
		const membership = await getMembership(ctx.db, userId);
		if (membership && membership.teamId !== id) {
			throw new ConvexError('You already belong to another team.');
		}
		if (membership?.role === 'admin') {
			throw new ConvexError('Step down as an admin before switching to SSO.');
		}
		if (membership?.sso) {
			throw new ConvexError('Your team membership already uses SSO.');
		}
		const state = oauth.generateRandomState();
		const proof = oauth.generateRandomState();
		const flowId = await ctx.db.insert('ssoFlows', {
			number,
			issuer,
			clientId,
			teamId: id,
			redirectTo: url.href,
			userId,
			membershipId: membership?._id,
			state,
			proof,
			nonce: oauth.generateRandomNonce(),
			verifier: oauth.generateRandomCodeVerifier(),
		});
		await ctx.scheduler.runAfter(lifetime, internal.sso.discard, { flowId });
		const redirect = new URL('/desktop-sign-in', env.STUDIO_ORIGIN);
		redirect.searchParams.set('sso', state);
		return { redirect: redirect.href, proof };
	},
});

export const discard = internalMutation({
	args: { flowId: v.id('ssoFlows') },
	handler: async (ctx, { flowId }) => {
		if (await ctx.db.get('ssoFlows', flowId)) {
			await ctx.db.delete('ssoFlows', flowId);
		}
	},
});

export const pending = internalQuery({
	args: { state: v.string() },
	handler: async (ctx, { state }) => {
		const flow = await ctx.db
			.query('ssoFlows')
			.withIndex('by_state', (q) => q.eq('state', state))
			.unique();
		return flow && !flow.ticket && flow._creationTime + lifetime > Date.now() ? flow : null;
	},
});

// Native apps only open Studio's sign-in page. It asks Cloud where this configured provider accepts requests.
export const authorize = action({
	args: { state: v.string() },
	handler: async (ctx, { state }): Promise<string> => {
		const flow = await ctx.runQuery(internal.sso.pending, { state });
		if (!flow) {
			throw new ConvexError('Sign-in expired. Try again.');
		}
		const { server, client, callback, promptConsent } = await discover(flow);
		const url = new URL(server.authorization_endpoint ?? '');
		if (url.protocol !== 'https:') {
			throw new Error('Invalid authorization endpoint');
		}
		if (promptConsent) {
			url.searchParams.set('prompt', 'consent');
		}
		const params = {
			response_type: 'code',
			client_id: client.client_id,
			redirect_uri: callback,
			scope: 'openid offline_access',
			state,
			nonce: flow.nonce,
			code_challenge_method: 'S256',
			code_challenge: await oauth.calculatePKCECodeChallenge(flow.verifier),
		};
		for (const [key, value] of Object.entries(params)) {
			url.searchParams.set(key, value);
		}
		return url.href;
	},
});

export const saveTicket = internalMutation({
	args: {
		flowId: v.id('ssoFlows'),
		code: v.string(),
		subject: v.string(),
		expires: v.number(),
		refresh: v.string(),
	},
	handler: async (ctx, { flowId, ...ticket }) => {
		const flow = await ctx.db.get('ssoFlows', flowId);
		if (!flow || flow.ticket || flow._creationTime + lifetime <= Date.now()) {
			throw new Error('Expired sign-in');
		}
		await ctx.db.patch('ssoFlows', flowId, { ticket });
	},
});

export const ssoCallback = httpAction(async (ctx, request) => {
	const url = new URL(request.url);
	const flow = await ctx.runQuery(internal.sso.pending, { state: url.searchParams.get('state') ?? '' });
	if (!flow || url.pathname !== '/oauth/sso/' + flow.number) {
		return new Response('Invalid sign-in request.', { status: 400 });
	}
	const redirect = new URL(flow.redirectTo);
	const native = redirect.pathname === '/desktop-sign-in';
	try {
		const { server, client, authenticate, callback } = await discover(flow);
		const params = oauth.validateAuthResponse(server, client, url, flow.state);
		const response = await oauth.authorizationCodeGrantRequest(
			server,
			client,
			authenticate,
			params,
			callback,
			flow.verifier,
		);
		const tokens = await oauth.processAuthorizationCodeResponse(server, client, response, {
			expectedNonce: flow.nonce,
			requireIdToken: true,
		});
		await oauth.validateApplicationLevelSignature(server, response);
		const claims = oauth.getValidatedIdTokenClaims(tokens);
		if (!claims?.sub || !tokens.refresh_token) {
			throw new Error('Incomplete sign-in');
		}
		const code = oauth.generateRandomState();
		await ctx.runMutation(internal.sso.saveTicket, {
			flowId: flow._id,
			code,
			subject: claims.sub,
			expires: claims.exp * 1000,
			refresh: tokens.refresh_token,
		});
		redirect.searchParams.set(native ? 'convexAuthCode' : 'teamCode', code);
	} catch {
		redirect.searchParams.set(
			native ? 'convexAuthError' : 'teamError',
			url.searchParams.get('error') === 'access_denied' ? 'access_denied' : 'other',
		);
	}
	return new Response(null, {
		status: 302,
		headers: { Location: redirect.href, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
	});
});

// A separate expiry job removes access even when the provider is unreachable. A successful
// refresh moves the deadline, so older jobs no longer match.
async function schedule(ctx: MutationCtx, id: Id<'ssoGrants'>, expires: number) {
	const args = { id, expires };
	await ctx.scheduler.runAt(expires, internal.sso.expire, args);
	await ctx.scheduler.runAfter(Math.floor((expires - Date.now()) * 0.8), internal.sso.renew, args);
}

export const complete = mutation({
	args: { proof: v.string(), code: v.string() },
	handler: async (ctx, { proof, code }) => {
		const userId = await getAuthUserId(ctx);
		const flow = await ctx.db
			.query('ssoFlows')
			.withIndex('by_proof', (q) => q.eq('proof', proof))
			.unique();
		const ticket = flow?.ticket;
		if (
			!userId ||
			flow?.userId !== userId ||
			!ticket ||
			ticket.code !== code ||
			flow._creationTime + lifetime <= Date.now() ||
			ticket.expires <= Date.now()
		) {
			throw new ConvexError('Couldn’t verify your membership. Start again from the same Cloud account.');
		}
		connection(flow);
		const { teamId, issuer, number, clientId } = flow;
		const membership = await getMembership(ctx.db, userId);
		if (
			!(await ctx.db.get('users', userId)) ||
			!(await ctx.db.get('teams', teamId)) ||
			membership?._id !== flow.membershipId ||
			(membership && (membership.teamId !== teamId || membership.role === 'admin' || membership.sso))
		) {
			throw new ConvexError('Your team membership changed. Try again.');
		}
		const identity = await ctx.db
			.query('ssoGrants')
			.withIndex('by_identity', (q) => q.eq('teamId', teamId).eq('issuer', issuer).eq('subject', ticket.subject))
			.unique();
		if (identity) {
			throw new ConvexError('This team identity already belongs to another Cloud member.');
		}
		await ctx.db.delete('ssoFlows', flow._id);
		const sso = await ctx.db.insert('ssoGrants', {
			userId,
			teamId,
			issuer,
			clientId,
			number,
			subject: ticket.subject,
			refresh: ticket.refresh,
			expires: ticket.expires,
		});
		if (membership) {
			await ctx.db.patch('memberships', membership._id, { sso });
		} else {
			await ctx.db.insert('memberships', { userId, teamId, role: 'member', sso });
			await track(ctx, userId, { event: 'cloud:team_join', team_id: teamId, source: 'studio' });
		}
		await schedule(ctx, sso, ticket.expires);
	},
});

const deadline = { id: v.id('ssoGrants'), expires: v.number() };
export const current = internalQuery({
	args: deadline,
	handler: async (ctx, { id, expires }) => {
		const grant = await ctx.db.get('ssoGrants', id);
		return grant?.expires === expires && expires > Date.now() ? grant : null;
	},
});

export const renew = internalAction({
	args: deadline,
	handler: async (ctx, args) => {
		const grant = await ctx.runQuery(internal.sso.current, args);
		if (!grant) {
			return;
		}
		const { server, client, authenticate } = await discover(grant);
		const response = await oauth.refreshTokenGrantRequest(server, client, authenticate, grant.refresh);
		const tokens = await oauth.processRefreshTokenResponse(server, client, response);
		await oauth.validateApplicationLevelSignature(server, response);
		const claims = oauth.getValidatedIdTokenClaims(tokens);
		if (!claims || claims.sub !== grant.subject) {
			return;
		}
		await ctx.runMutation(internal.sso.extend, {
			...args,
			next: claims.exp * 1000,
			refresh: tokens.refresh_token ?? grant.refresh,
		});
	},
});

export const extend = internalMutation({
	args: { ...deadline, next: v.number(), refresh: v.string() },
	handler: async (ctx, { id, expires, next, refresh }) => {
		const grant = await ctx.db.get('ssoGrants', id);
		if (grant?.expires !== expires || expires <= Date.now() || next <= expires) {
			return;
		}
		await ctx.db.patch('ssoGrants', id, { expires: next, refresh });
		await schedule(ctx, id, next);
	},
});

export const expire = internalMutation({
	args: deadline,
	handler: async (ctx, { id, expires }) => {
		const grant = await ctx.db.get('ssoGrants', id);
		if (grant?.expires !== expires || expires > Date.now()) {
			return;
		}
		const membership = await getMembership(ctx.db, grant.userId);
		if (membership?.role === 'member' && membership.sso === id) {
			await endMembership(ctx, membership);
		}
	},
});

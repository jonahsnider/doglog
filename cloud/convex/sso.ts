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
	type QueryCtx,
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

type Client = NonNullable<Doc<'ssoProviders'>['client']>;

async function settingsFor(ctx: QueryCtx, teamId: Id<'teams'>, number?: string) {
	const saved = await ctx.db
		.query('ssoProviders')
		.withIndex('by_team', (q) => q.eq('teamId', teamId))
		.unique();
	if (saved) return saved;
	// A saved setting, including an explicit disable, takes precedence over deployment configuration.
	const entry = Object.entries(configuredProviders()).find(
		([code, client]) => client.teamId === teamId && (number === undefined || number === code),
	);
	return {
		_id: undefined,
		teamId,
		number: entry?.[0] ?? teamId,
		revision: '',
		grantEpoch: undefined,
		client: entry ? { ...entry[1], promptConsent: entry[1].promptConsent ?? false } : null,
	};
}

function callbackUrl(number: string) {
	return new URL('/oauth/sso/' + number, env.CONVEX_SITE_URL).href;
}

async function membershipFor(ctx: QueryCtx) {
	const userId = await getAuthUserId(ctx);
	return userId ? getMembership(ctx.db, userId) : null;
}

export const settings = query({
	args: {},
	handler: async (ctx) => {
		const member = await membershipFor(ctx);
		if (!member) return null;
		const { client, number, revision } = await settingsFor(ctx, member.teamId);
		return {
			number,
			issuer: client?.issuer ?? null,
			admin:
				member.role === 'admin'
					? {
							callback: callbackUrl(number),
							revision,
							clientId: client?.clientId ?? '',
							promptConsent: client?.promptConsent ?? false,
						}
					: null,
		};
	},
});

export const teamNumber = query({
	args: {},
	handler: async (ctx) => {
		const member = await membershipFor(ctx);
		if (!member || (member.role === 'member' && member.sso)) return null;
		const { client, number } = await settingsFor(ctx, member.teamId);
		return client ? number : null;
	},
});

async function provider(ctx: QueryCtx, number: string) {
	const saved = await ctx.db
		.query('ssoProviders')
		.withIndex('by_number', (q) => q.eq('number', number))
		.unique();
	if (saved?.client) return { ...saved.client, teamId: saved.teamId, revision: saved.revision };
	const entries = configuredProviders();
	const entry = entries[number];
	if (!saved && Object.hasOwn(entries, number) && entry) {
		const teamId = ctx.db.normalizeId('teams', entry.teamId);
		if (teamId && !(await settingsFor(ctx, teamId))._id)
			return { ...entry, teamId, revision: '', promptConsent: entry.promptConsent ?? false };
	}
	throw new ConvexError('This team hasn’t set up SSO. Check the SSO code or ask an admin for an invite.');
}

async function connection(ctx: QueryCtx, flow: Doc<'ssoFlows'> | Doc<'ssoGrants'>) {
	const config = await settingsFor(ctx, flow.teamId, flow.number);
	if ('state' in flow ? (flow.revision ?? '') !== config.revision : flow.grantEpoch !== config.grantEpoch) {
		return null;
	}
	const draft = 'setup' in flow ? flow.setup : undefined;
	const client = draft ?? config.client;
	if (!client || config.number !== flow.number || client.issuer !== flow.issuer || client.clientId !== flow.clientId) {
		return null;
	}
	return { client: { ...client, deploymentConfigured: !draft && !config._id }, grantEpoch: config.grantEpoch };
}

function issuerUrl(value: string) {
	const url = URL.parse(value);
	if (
		!url ||
		url.protocol !== 'https:' ||
		url.username ||
		url.password ||
		url.port ||
		url.search ||
		url.hash ||
		!/^([a-z0-9-]+\.)+[a-z][a-z0-9-]+$/u.test(url.hostname) ||
		/\.(localhost|local|internal)$/u.test(url.hostname)
	) {
		throw new ConvexError('Enter a public HTTPS issuer URL without a query or fragment.');
	}
	return url;
}

async function discover(number: string, config: Client & { deploymentConfigured: boolean }) {
	const issuer = config.deploymentConfigured ? new URL(config.issuer) : issuerUrl(config.issuer);
	const server = await oauth.processDiscoveryResponse(issuer, await oauth.discoveryRequest(issuer));
	// A team-supplied discovery document must not redirect credentials or users to other hosts.
	if (
		server.issuer !== config.issuer ||
		(!config.deploymentConfigured &&
			[server.authorization_endpoint, server.token_endpoint, server.jwks_uri].some((endpoint) => {
				const url = new URL(endpoint ?? '');
				return url.origin !== issuer.origin || url.username || url.password;
			}))
	) {
		throw new Error('Unexpected issuer or endpoint');
	}
	return {
		server,
		promptConsent: config.promptConsent,
		client: { client_id: config.clientId },
		authenticate: oauth.ClientSecretBasic(config.clientSecret),
		callback: callbackUrl(number),
	};
}

async function saveProvider(ctx: MutationCtx, teamId: Id<'teams'>, revision: string, client: Client | null) {
	const current = await settingsFor(ctx, teamId);
	if (current.revision !== revision) throw new ConvexError('Your team’s SSO settings changed. Try again.');
	// Secret rotation keeps existing grants. Disabling or replacing a provider retires them permanently.
	const sameClient = client && current.client?.issuer === client.issuer && current.client.clientId === client.clientId;
	const data = {
		teamId,
		number: current.number,
		client,
		revision: oauth.generateRandomState(),
		grantEpoch: sameClient ? current.grantEpoch : oauth.generateRandomState(),
	};
	if (current._id) await ctx.db.replace('ssoProviders', current._id, data);
	else await ctx.db.insert('ssoProviders', data);
}

export const disable = mutation({
	args: { teamId: v.id('teams'), revision: v.string() },
	handler: async (ctx, { teamId, revision }) => {
		const member = await membershipFor(ctx);
		if (member?.role !== 'admin' || member.teamId !== teamId)
			throw new ConvexError('Only team admins can change SSO settings.');
		await saveProvider(ctx, teamId, revision, null);
	},
});

export const enable = mutation({
	args: { flowId: v.id('ssoFlows') },
	handler: async (ctx, { flowId }) => {
		const member = await membershipFor(ctx);
		const flow = await ctx.db.get('ssoFlows', flowId);
		if (
			member?.role !== 'admin' ||
			!flow?.setup ||
			!flow.verified ||
			member._id !== flow.membershipId ||
			member.teamId !== flow.teamId ||
			member.userId !== flow.userId ||
			flow._creationTime + lifetime <= Date.now()
		) {
			throw new ConvexError('Test the connection again before saving.');
		}
		await saveProvider(ctx, member.teamId, flow.revision ?? '', flow.setup);
		await ctx.db.delete('ssoFlows', flowId);
	},
});

// Studio keeps proof on the initiating device. Only the separate state goes to the browser and issuer.
export const start = mutation({
	args: {
		number: v.string(),
		redirectTo: v.string(),
		setup: v.optional(
			v.object({
				teamId: v.id('teams'),
				revision: v.string(),
				issuer: v.string(),
				clientId: v.string(),
				clientSecret: v.string(),
				promptConsent: v.boolean(),
			}),
		),
	},
	handler: async (ctx, { number, redirectTo, setup }) => {
		const userId = await getAuthUserId(ctx);
		if (!userId) {
			throw new ConvexError('Sign in to Cloud before joining a team.');
		}

		const url = new URL(redirectTo);
		if (url.origin !== new URL(env.STUDIO_ORIGIN).origin || url.username || url.password) {
			throw new ConvexError('Invalid return URL.');
		}

		const membership = await getMembership(ctx.db, userId);
		let draft: Client | undefined;
		if (setup) {
			if (membership?.role !== 'admin' || membership.teamId !== setup.teamId)
				throw new ConvexError('Only team admins can change SSO settings.');
			const current = await settingsFor(ctx, setup.teamId);
			if (current.number !== number || current.revision !== setup.revision)
				throw new ConvexError('Your team’s SSO settings changed. Try again.');
			issuerUrl(setup.issuer);
			if (
				!setup.clientId.trim() ||
				!setup.clientSecret.trim() ||
				setup.clientId.length > 1024 ||
				setup.clientSecret.length > 8192 ||
				setup.issuer.length > 2048
			)
				throw new ConvexError('Check the issuer, client ID and client secret.');
			draft = {
				issuer: setup.issuer,
				clientId: setup.clientId,
				clientSecret: setup.clientSecret,
				promptConsent: setup.promptConsent,
			};
		}
		const { issuer, teamId: id, clientId, revision } = setup ?? (await provider(ctx, number));
		if (!(await ctx.db.get('teams', id))) throw new ConvexError('This team no longer exists.');
		if (membership && membership.teamId !== id) throw new ConvexError('You already belong to another team.');
		if (membership?.role === 'admin' && !setup) throw new ConvexError('Step down as an admin before switching to SSO.');
		if (membership?.role === 'member' && membership.sso)
			throw new ConvexError('Your team membership already uses SSO.');
		const state = oauth.generateRandomState();
		const proof = oauth.generateRandomState();
		const flowId = await ctx.db.insert('ssoFlows', {
			revision,
			setup: draft,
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
		return flow && !flow.ticket && !flow.verified && flow._creationTime + lifetime > Date.now()
			? { ...flow, config: (await connection(ctx, flow))?.client ?? null }
			: null;
	},
});

// Native apps only open Studio's sign-in page. It asks Cloud where this configured provider accepts requests.
export const authorize = action({
	args: { state: v.string() },
	handler: async (ctx, { state }): Promise<string> => {
		const flow = await ctx.runQuery(internal.sso.pending, { state });
		if (!flow?.config) {
			throw new ConvexError('Sign-in expired. Try again.');
		}
		const { server, client, callback, promptConsent } = await discover(flow.number, flow.config);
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
		if (!flow || flow.ticket || flow.verified || flow._creationTime + lifetime <= Date.now()) {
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
		if (!flow.config) throw new Error('SSO settings changed');
		const { server, client, authenticate, callback } = await discover(flow.number, flow.config);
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
		if (flow.setup) {
			const renewal = await oauth.refreshTokenGrantRequest(server, client, authenticate, tokens.refresh_token);
			const renewed = await oauth.processRefreshTokenResponse(server, client, renewal);
			await oauth.validateApplicationLevelSignature(server, renewal);
			if (oauth.getValidatedIdTokenClaims(renewed)?.sub !== claims.sub) throw new Error('Refresh failed');
		}
		const code = oauth.generateRandomState();
		await ctx.runMutation(internal.sso.saveTicket, {
			flowId: flow._id,
			code,
			subject: claims.sub,
			expires: claims.exp * 1000,
			refresh: flow.setup ? '' : tokens.refresh_token,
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
		const config = await connection(ctx, flow);
		if (!config) throw new ConvexError('Your team’s SSO settings changed. Sign in again.');
		if (flow.setup) {
			const admin = await getMembership(ctx.db, userId);
			if (admin?.role !== 'admin' || admin._id !== flow.membershipId || admin.teamId !== flow.teamId)
				throw new ConvexError('Only team admins can change SSO settings.');
			await ctx.db.patch('ssoFlows', flow._id, { ticket: undefined, verified: true });
			return { flowId: flow._id, issuer: flow.issuer, clientId: flow.clientId };
		}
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
			grantEpoch: config.grantEpoch,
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
		return null;
	},
});

const deadline = { id: v.id('ssoGrants'), expires: v.number() };
export const current = internalQuery({
	args: deadline,
	handler: async (ctx, { id, expires }) => {
		const grant = await ctx.db.get('ssoGrants', id);
		if (grant?.expires !== expires || expires <= Date.now()) return null;
		const config = await connection(ctx, grant);
		return config ? { ...grant, config: config.client } : null;
	},
});

export const renew = internalAction({
	args: deadline,
	handler: async (ctx, args) => {
		const grant = await ctx.runQuery(internal.sso.current, args);
		if (!grant) {
			return;
		}
		const { server, client, authenticate } = await discover(grant.number, grant.config);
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
		if (grant?.expires !== expires || expires <= Date.now() || next <= expires || !(await connection(ctx, grant))) {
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

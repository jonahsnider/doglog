import mcpSchema from '../node_modules/@convex-dev/mcp/src/component/schema.ts';
import { registerCore, sessionIdentity } from '@convex-dev/auth/test';
import { convexTest } from 'convex-test';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterEach, expect, test, vi } from 'vite-plus/test';
import { api, components, internal } from './_generated/api';
import schema from './schema';

const modules = import.meta.glob('./**/*.ts');
const origin = 'https://studio.example.test';
const issuer = 'https://id.example.test';
const request = { number: '581', redirectTo: origin + '/?cloudReturn=example' };
afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

async function setup(keys = issuer + '/keys') {
	vi.useFakeTimers();
	vi.stubEnv('STUDIO_ORIGIN', origin);
	vi.stubEnv('CONVEX_SITE_URL', 'https://site.example.test');
	vi.stubEnv('CONVEX_CLOUD_URL', 'https://cloud.example.test');
	const t = convexTest(schema, modules);
	registerCore(t);
	t.registerComponent('mcp', mcpSchema, import.meta.glob('../node_modules/@convex-dev/mcp/src/component/**/*.ts'));
	const teamId = await t.run((ctx) => ctx.db.insert('teams', { name: 'Robotics', epoch: 1 }));
	vi.stubEnv(
		'AUTH_SSO_PROVIDERS',
		JSON.stringify({ 581: { issuer, teamId, clientId: 'studio', clientSecret: 'secret', promptConsent: true } }),
	);
	const { privateKey, publicKey } = await generateKeyPair('RS256');
	let nonce = '';
	let invalidSignature = false;
	let renewals = 0;
	vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit) => {
		const request = new Request(input, init);
		switch (request.url) {
			case issuer + '/.well-known/openid-configuration':
				return Response.json({
					issuer,
					authorization_endpoint: issuer + '/authorize',
					token_endpoint: issuer + '/token',
					jwks_uri: keys,
				});
			case keys:
				return Response.json({ keys: [{ ...(await exportJWK(publicKey)), kid: 'test', alg: 'RS256' }] });
			case issuer + '/token': {
				expect(decodeURIComponent(atob(request.headers.get('Authorization')!.slice(6)))).toBe(
					'studio:' + draft.clientSecret,
				);
				const params = new URLSearchParams(await request.text());
				const refreshed = params.has('refresh_token');
				if (refreshed) {
					renewals++;
					expect(params.get('refresh_token')).toBe('original');
				} else {
					expect(params.get('code_verifier')).toBeTruthy();
				}
				const idToken = await new SignJWT({ name: 'Ada', nonce })
					.setProtectedHeader({ alg: 'RS256', kid: 'test' })
					.setIssuedAt()
					.setIssuer(issuer)
					.setAudience('studio')
					.setSubject('ada')
					.setExpirationTime('10m')
					.sign(privateKey);
				return Response.json({
					access_token: 'unused',
					token_type: 'Bearer',
					id_token: invalidSignature ? idToken.slice(0, -8) + 'AAAAAAAA' : idToken,
					refresh_token: refreshed ? 'rotated' : 'original',
				});
			}
			default:
				throw new Error(request.url);
		}
	});
	async function callback(start: { redirect: string }, invalid?: 'nonce' | 'signature', number = '581') {
		const state = new URL(start.redirect).searchParams.get('sso')!;
		const url = new URL(await t.action(api.sso.authorize, { state }));
		expect(url.searchParams.get('redirect_uri')).toBe('https://site.example.test/oauth/sso/' + number);
		expect(url.searchParams.get('prompt')).toBe('consent');
		expect(url.searchParams.get('scope')).toBe('openid offline_access');
		expect(url.searchParams.get('code_challenge_method')).toBe('S256');
		invalidSignature = invalid === 'signature';
		nonce = invalid === 'nonce' ? 'wrong' : url.searchParams.get('nonce')!;
		const response = await t.fetch('/oauth/sso/' + number + '?code=provider-code&state=' + state);
		return new URL(response.headers.get('location')!).searchParams;
	}
	async function personalAccount() {
		const userId = await t.run((ctx) => ctx.db.insert('users', { displayName: 'Personal name' }));
		const tokens = await t.mutation(components.auth.public._internal_dangerous_signIn, {
			userId,
			componentPath: 'authPasskey',
			claims: { method: 'passkey', profile: {} },
			accessTokenTtlSeconds: 3600,
			refreshInactivityTimeoutSeconds: 86400,
			sessionMaxLifetimeSeconds: 86400,
		});
		const client = t.withIdentity(sessionIdentity(tokens));
		async function verify() {
			const start = await client.mutation(api.sso.start, request);
			const code = (await callback(start)).get('teamCode');
			if (!code) {
				throw new Error('Provider verification failed');
			}
			return { proof: start.proof, code };
		}
		return { client, userId, verify };
	}
	const admin = await personalAccount();
	await t.run((ctx) => ctx.db.insert('memberships', { teamId, userId: admin.userId, role: 'admin' }));
	const draft = { teamId, revision: '', issuer, clientId: 'studio', clientSecret: 'secret', promptConsent: true };
	async function testClient(number: string) {
		const start = await admin.client.mutation(api.sso.start, { ...request, number, setup: draft });
		const code = (await callback(start, undefined, number)).get('teamCode')!;
		const result = await admin.client.mutation(api.sso.complete, { proof: start.proof, code });
		if (!result) throw new Error('Expected a tested provider');
		return { flowId: result.flowId };
	}
	return { t, teamId, admin, callback, personalAccount, draft, testClient, renewals: () => renewals };
}

test('only the initiating personal account can use a team authorization, once', async () => {
	const { t, teamId, personalAccount } = await setup();
	const { client, userId, verify } = await personalAccount();
	const other = await personalAccount();
	await expect(t.mutation(api.sso.start, request)).rejects.toThrow('Sign in to Cloud');
	await expect(client.mutation(api.sso.start, { ...request, redirectTo: issuer })).rejects.toThrow('Invalid return');
	await expect(client.mutation(api.sso.start, { ...request, number: '999' })).rejects.toThrow('hasn’t set up');
	const result = await verify();
	await expect(t.mutation(api.sso.complete, result)).rejects.toThrow('Couldn’t verify');
	await expect(other.client.mutation(api.sso.complete, result)).rejects.toThrow('Couldn’t verify');
	await expect(client.mutation(api.sso.complete, result)).resolves.toBeNull();
	await expect(client.mutation(api.sso.complete, result)).rejects.toThrow('Couldn’t verify');
	expect(await client.query(api.users.getCurrent)).toMatchObject({ id: userId, displayName: 'Personal name' });
	expect(await t.query(components.auth.public.listSessions, { userId })).toHaveLength(1);
	expect(await client.query(api.teams.getMine)).toMatchObject({ id: teamId, sso: true });
	await expect(other.client.mutation(api.sso.complete, await other.verify())).rejects.toThrow('another Cloud member');
});

test.each(['nonce', 'signature'] as const)('rejects an invalid %s', async (invalid) => {
	const { personalAccount, callback } = await setup();
	const { client } = await personalAccount();
	const start = await client.mutation(api.sso.start, request);
	expect((await callback(start, invalid)).has('teamError')).toBe(true);
	expect(await client.query(api.teams.getMine)).toBeNull();
});

test('switching to SSO preserves membership until expiry and leaves personal access intact', async () => {
	const { t, teamId, personalAccount, admin } = await setup();
	const { client, userId, verify } = await personalAccount();
	const membershipId = await t.run((ctx) => ctx.db.insert('memberships', { teamId, userId, role: 'member' }));
	const principal = `team:${teamId}:${membershipId}`;
	await t.mutation(components.mcp.grants.createApiKey, {
		userId: principal,
		name: 'Shared bot',
		scopes: [],
		resource: await t.query(api.agents.serverUrl),
		hash: 'test-hash',
	});
	expect(await client.query(api.sso.teamNumber)).toBe('581');
	await client.mutation(api.sso.complete, await verify());
	expect(await client.query(api.teams.getMine)).toMatchObject({ membershipId, sso: true });
	await expect(admin.client.mutation(api.teams.promote, { membershipId })).rejects.toThrow('SSO');
	const grant = () => t.run((ctx) => ctx.db.query('ssoGrants').unique());
	const initial = (await grant())!;
	vi.setSystemTime(Date.now() + 480_000);
	const args = { id: initial._id, expires: initial.expires };
	await t.action(internal.sso.renew, args);
	const next = (await grant())!;
	expect(next.refresh).toBe('rotated');
	vi.setSystemTime(initial.expires + 1);
	await t.mutation(internal.sso.expire, args);
	expect(await client.query(api.teams.getMine)).toMatchObject({ membershipId });
	vi.setSystemTime(next.expires + 1);
	await t.mutation(internal.sso.expire, { id: next._id, expires: next.expires });
	expect(await client.query(api.teams.getMine)).toBeNull();
	expect(await grant()).toBeNull();
	expect(await t.query(components.mcp.grants.list, { userId: principal })).toHaveLength(1);
	expect(await client.query(api.users.getCurrent)).toMatchObject({ id: userId, displayName: 'Personal name' });
	await client.mutation(api.teams.create, { name: 'New team' });
	expect(await client.query(api.teams.getMine)).toMatchObject({ name: 'New team' });
});

test('leaving clears the grant and late expiry cannot remove a new membership', async () => {
	const { t, personalAccount } = await setup();
	const { client, verify } = await personalAccount();
	await client.mutation(api.sso.complete, await verify());
	const grant = (await t.run((ctx) => ctx.db.query('ssoGrants').unique()))!;
	await client.mutation(api.teams.leave, {});
	expect(await t.run((ctx) => ctx.db.get('ssoGrants', grant._id))).toBeNull();
	await client.mutation(api.teams.create, { name: 'Other' });
	vi.setSystemTime(grant.expires + 1);
	await t.mutation(internal.sso.expire, { id: grant._id, expires: grant.expires });
	expect(await client.query(api.teams.getMine)).toMatchObject({ name: 'Other' });
});

test('an admin cannot switch and a pending conversion cannot restore removed access', async () => {
	const { t, admin, personalAccount, teamId } = await setup();
	expect(await admin.client.query(api.sso.teamNumber)).toBe('581');
	await expect(admin.client.mutation(api.sso.start, request)).rejects.toThrow('Step down');
	const { client, userId, verify } = await personalAccount();
	const membershipId = await t.run((ctx) => ctx.db.insert('memberships', { teamId, userId, role: 'member' }));
	const result = await verify();
	await admin.client.mutation(api.teams.removeMember, { membershipId });
	await expect(client.mutation(api.sso.complete, result)).rejects.toThrow('membership changed');
	expect(await client.query(api.teams.getMine)).toBeNull();
});

test('the native browser returns only the ticket to the app, which still needs its personal session', async () => {
	const { t, personalAccount, callback } = await setup();
	const { client } = await personalAccount();
	const start = await client.mutation(api.sso.start, {
		number: '581',
		redirectTo: origin + '/desktop-sign-in?key=device',
	});
	const params = await callback(start);
	expect(params.get('key')).toBe('device');
	expect(params.has('teamCode')).toBe(false);
	const code = params.get('convexAuthCode')!;
	const result = { proof: start.proof, code };
	await expect(t.mutation(api.sso.complete, result)).rejects.toThrow('Couldn’t verify');
	await client.mutation(api.sso.complete, result);
	expect(await client.query(api.teams.getMine)).toMatchObject({ sso: true });
});

test('a new team can test, enable and disable its own provider without a deployment change', async () => {
	const { t, teamId, admin, personalAccount, callback, testClient, renewals } = await setup();
	vi.stubEnv('AUTH_SSO_PROVIDERS', '{}');
	const initial = await admin.client.query(api.sso.settings);
	expect(initial).toMatchObject({ issuer: null, admin: { callback: 'https://site.example.test/oauth/sso/' + teamId } });
	const tested = await testClient(teamId);
	expect(renewals()).toBe(1);
	expect(await admin.client.query(api.sso.settings)).toEqual(initial);
	expect(await admin.client.query(api.teams.getMine)).toMatchObject({ role: 'admin' });
	expect(await t.run((ctx) => ctx.db.query('ssoGrants').first())).toBeNull();
	const { client } = await personalAccount();
	await expect(client.mutation(api.sso.enable, tested)).rejects.toThrow('Test the connection');
	await expect(client.mutation(api.sso.start, { ...request, number: teamId })).rejects.toThrow('hasn’t set up');
	await admin.client.mutation(api.sso.enable, tested);
	await expect(admin.client.mutation(api.sso.enable, tested)).rejects.toThrow('Test the connection');
	const settings = await admin.client.query(api.sso.settings);
	expect(settings?.admin).not.toHaveProperty('clientSecret');
	expect(settings?.issuer).toBe(issuer);
	const start = await client.mutation(api.sso.start, { ...request, number: teamId });
	const code = (await callback(start, undefined, teamId)).get('teamCode')!;
	await client.mutation(api.sso.complete, { proof: start.proof, code });
	expect(await client.query(api.sso.settings)).toEqual({ issuer, number: teamId, admin: null });
	const disable = { teamId, revision: settings!.admin!.revision };
	await expect(client.mutation(api.sso.disable, disable)).rejects.toThrow('Only team admins');
	await admin.client.mutation(api.sso.disable, disable);
	expect(await client.query(api.sso.settings)).toMatchObject({ issuer: null });
});

test('settings are scoped to the current admin, team and revision, including an existing deployment provider', async () => {
	const { t, teamId, admin, personalAccount, testClient, draft } = await setup();
	const { userId, client } = await personalAccount();
	const id = await t.run((ctx) => ctx.db.insert('memberships', { userId, teamId, role: 'member' }));
	await expect(client.mutation(api.sso.start, { ...request, setup: draft })).rejects.toThrow('Only team admins');
	const other = await t.run((ctx) => ctx.db.insert('teams', { name: 'Other', epoch: 1 }));
	await expect(
		admin.client.mutation(api.sso.start, { ...request, setup: { ...draft, teamId: other } }),
	).rejects.toThrow('Only team admins');
	await expect(admin.client.mutation(api.sso.start, { ...request, number: '999', setup: draft })).rejects.toThrow(
		'changed',
	);
	const tested = await testClient('581');
	await admin.client.mutation(api.teams.promote, { membershipId: id });
	const mine = (await admin.client.query(api.teams.getMine))!;
	await client.mutation(api.teams.demote, { membershipId: mine.membershipId });
	await expect(admin.client.mutation(api.sso.enable, tested)).rejects.toThrow('Test the connection');
	await client.mutation(api.sso.disable, { teamId, revision: '' });
	await client.mutation(api.teams.promote, { membershipId: mine.membershipId });
	await expect(admin.client.mutation(api.sso.enable, tested)).rejects.toThrow('changed');
	await expect((await personalAccount()).client.mutation(api.sso.start, request)).rejects.toThrow('hasn’t set up');
});

test('a failed test cannot replace a working connection or redirect its credentials', async () => {
	const { t, admin, callback, draft } = await setup();
	for (const invalid of ['http://login.example.org', 'https://127.0.0.1', 'https://user@login.example.org']) {
		await expect(
			admin.client.mutation(api.sso.start, { ...request, setup: { ...draft, issuer: invalid } }),
		).rejects.toThrow('HTTPS');
	}
	const start = await admin.client.mutation(api.sso.start, { ...request, setup: draft });
	const flowId = (await t.run((ctx) => ctx.db.query('ssoFlows').unique()))!._id;
	await expect(admin.client.mutation(api.sso.enable, { flowId })).rejects.toThrow('Test the connection');
	expect((await callback(start, 'signature')).has('teamError')).toBe(true);
	await expect(admin.client.mutation(api.sso.enable, { flowId })).rejects.toThrow('Test the connection');
	const discovery = vi.fn(async () =>
		Response.json({
			issuer,
			authorization_endpoint: issuer + '/authorize',
			token_endpoint: 'https://other.example.test/token',
			jwks_uri: issuer + '/keys',
		}),
	);
	vi.stubGlobal('fetch', discovery);
	await expect(
		t.action(api.sso.authorize, { state: new URL(start.redirect).searchParams.get('sso')! }),
	).rejects.toThrow('Unexpected issuer');
	expect(discovery).toHaveBeenCalledTimes(1);
	expect(await admin.client.query(api.sso.teamNumber)).toBe('581');
});

test('disabling SSO invalidates pending sign-ins and prevents in-flight renewal from extending access', async () => {
	const { t, admin, personalAccount, teamId } = await setup();
	const { client, verify } = await personalAccount();
	await client.mutation(api.sso.complete, await verify());
	const pending = await (await personalAccount()).client.mutation(api.sso.start, request);
	const state = new URL(pending.redirect).searchParams.get('sso')!;
	const grant = (await t.run((ctx) => ctx.db.query('ssoGrants').unique()))!;
	const deadline = { id: grant._id, expires: grant.expires };
	expect(await t.query(internal.sso.current, deadline)).not.toBeNull();
	await admin.client.mutation(api.sso.disable, { teamId, revision: '' });
	const response = await t.fetch('/oauth/sso/581?code=provider-code&state=' + state);
	expect(new URL(response.headers.get('location')!).searchParams.has('teamError')).toBe(true);
	await t.mutation(internal.sso.extend, { ...deadline, next: grant.expires + 600000, refresh: 'new' });
	vi.setSystemTime(grant.expires + 1);
	await t.mutation(internal.sso.expire, deadline);
	expect(await client.query(api.teams.getMine)).toBeNull();
});

test('rotating a deployment client secret keeps the callback, code and existing grants after migration', async () => {
	const { t, admin, personalAccount, draft, testClient } = await setup();
	const { client, verify } = await personalAccount();
	await client.mutation(api.sso.complete, await verify());
	const { _id: id, expires } = (await t.run((ctx) => ctx.db.query('ssoGrants').unique()))!;
	draft.clientSecret = 'rotated-secret';
	await admin.client.mutation(api.sso.enable, await testClient('581'));
	vi.stubEnv('AUTH_SSO_PROVIDERS', '{}');
	expect(await admin.client.query(api.sso.settings)).toMatchObject({
		number: '581',
		admin: { callback: 'https://site.example.test/oauth/sso/581' },
	});
	vi.setSystemTime(Date.now() + 480000);
	await t.action(internal.sso.renew, { id, expires });
	expect((await t.run((ctx) => ctx.db.get('ssoGrants', id)))!.expires).toBeGreaterThan(expires);
});

test('deployment providers keep their original join codes and external signing keys on renewal', async () => {
	const { t, teamId, personalAccount, callback } = await setup('https://keys.example.test/jwks');
	const provider = { teamId, issuer, clientId: 'studio', clientSecret: 'secret', promptConsent: true };
	vi.stubEnv('AUTH_SSO_PROVIDERS', JSON.stringify({ 581: provider, 582: provider }));
	const { client } = await personalAccount();
	const start = await client.mutation(api.sso.start, { ...request, number: '582' });
	const code = (await callback(start, undefined, '582')).get('teamCode')!;
	await client.mutation(api.sso.complete, { proof: start.proof, code });
	const { _id: id, expires } = (await t.run((ctx) => ctx.db.query('ssoGrants').unique()))!;
	vi.setSystemTime(Date.now() + 480000);
	await t.action(internal.sso.renew, { id, expires });
	expect((await t.run((ctx) => ctx.db.get('ssoGrants', id)))!.expires).toBeGreaterThan(expires);
});

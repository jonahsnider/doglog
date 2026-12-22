import { afterEach, expect, test, vi } from 'vite-plus/test';
import { POST } from '../routes/relay/turn';
import { signToken } from './tokens';

vi.mock('void/env', () => ({
	env: { DASHBOARD_SYNC_SECRET: 'secret', TURN_KEY_ID: 'key', TURN_API_TOKEN: 'api-token' },
}));
afterEach(() => vi.unstubAllGlobals());

test('only rate-limited, redeemed TURN tickets reach the credentials service', async () => {
	const { token } = await signToken('secret', 'turn', {
		site: 'https://cloud.example.test',
		id: 'id',
		peer: 'peer',
		userId: 'account',
		nonce: 'nonce',
	});
	const limit = vi.fn().mockResolvedValueOnce({ success: false }).mockResolvedValue({ success: true });
	const server = { urls: ['turn:example.test'], username: 'user', credential: 'credential' };
	const upstream = vi
		.fn()
		.mockResolvedValueOnce(new Response(null, { status: 401 }))
		.mockResolvedValueOnce(new Response(null, { status: 204 }))
		.mockResolvedValueOnce(Response.json({ iceServers: server }));
	vi.stubGlobal('fetch', upstream);
	const post = async (ticket: string) => {
		const result = await POST({
			req: { header: () => 'Bearer ' + ticket },
			env: { TURN_LIMIT: { limit } },
		} as unknown as Parameters<typeof POST>[0]);
		if (!(result instanceof Response)) throw new Error('Expected a response');
		return result;
	};
	expect((await post('invalid')).status).toBe(401);
	expect(limit).not.toHaveBeenCalled();
	expect((await post(token)).status).toBe(429);
	expect(limit).toHaveBeenCalledWith({ key: 'account' });
	expect(upstream).not.toHaveBeenCalled();
	expect((await post(token)).status).toBe(401);
	expect(upstream).toHaveBeenCalledTimes(1);
	const response = await post(token);
	expect(await response.json()).toEqual({ iceServers: [server] });
	expect(response.headers.get('Cache-Control')).toBe('no-store');
	// This Worker runtime rejects "error". Never follow a redirect with either bearer token.
	expect(upstream).toHaveBeenCalledWith(
		new URL('https://cloud.example.test/relay/redeem'),
		expect.objectContaining({ redirect: 'manual' }),
	);
	expect(upstream).toHaveBeenLastCalledWith(
		'https://rtc.live.cloudflare.com/v1/turn/keys/key/credentials/generate',
		expect.objectContaining({ body: JSON.stringify({ ttl: 600 }), redirect: 'manual' }),
	);
});

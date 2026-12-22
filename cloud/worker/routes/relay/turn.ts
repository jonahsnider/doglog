import { defineHandler } from 'void';
import { env } from 'void/env';
import { z } from 'zod';
import { verifyToken } from '../../dashboard-sync/tokens';

const headers = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
export const OPTIONS = defineHandler(
	() =>
		new Response(null, {
			headers: {
				...headers,
				'Access-Control-Allow-Headers': 'Authorization, Content-Type',
				'Access-Control-Allow-Methods': 'POST',
			},
		}),
);
const credentials = z.object({
	iceServers: z.object({ urls: z.array(z.string()), username: z.string(), credential: z.string() }),
});
export const POST = defineHandler(async (c) => {
	const bearer = c.req.header('Authorization');
	const token = bearer?.match(/^Bearer (.+)$/)?.[1];
	const ticket = token && (await verifyToken(env.DASHBOARD_SYNC_SECRET, 'turn', token));
	if (!ticket || !bearer) return new Response(null, { status: 401, headers });
	if (!env.TURN_KEY_ID || !env.TURN_API_TOKEN) return new Response(null, { status: 503, headers });
	const limit = await c.env.TURN_LIMIT.limit({ key: ticket.userId });
	if (!limit.success) return new Response(null, { status: 429, headers });
	try {
		const redeemed = await fetch(new URL('/relay/redeem', ticket.site), {
			method: 'POST',
			headers: { Authorization: bearer },
			redirect: 'manual',
			signal: AbortSignal.timeout(5000),
		});
		if (redeemed.status !== 204) return new Response(null, { status: 401, headers });
		const response = await fetch(
			`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate`,
			{
				method: 'POST',
				headers: { Authorization: `Bearer ${env.TURN_API_TOKEN}`, 'Content-Type': 'application/json' },
				body: JSON.stringify({ ttl: 600 }),
				redirect: 'manual',
				signal: AbortSignal.timeout(5000),
			},
		);
		if (response.ok) {
			const { iceServers } = credentials.parse(await response.json());
			return Response.json({ iceServers: [iceServers] }, { headers });
		}
	} catch {
		// Keep upstream errors and credentials out of the response.
	}
	return new Response(null, { status: 502, headers });
});

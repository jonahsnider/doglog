// What Convex and the dashboard sync Worker vouch for to each other, as JWTs signed with the secret they share
import { jwtVerify, SignJWT } from 'jose';
import { z } from 'zod';
import { receiptTtl, ticketTtl } from './protocol';

const teamClaims = z.object({
	teamId: z.string(),
	membershipId: z.string(),
	epoch: z.int(),
	encrypted: z.boolean(),
	admin: z.boolean(),
});
const tokens = {
	team: { ttl: ticketTtl, claims: teamClaims },
	// A batch of registered dashboards, separate so the WebSocket URL stays small.
	directory: {
		ttl: ticketTtl,
		claims: z.object({
			teamId: z.string(),
			epoch: z.int(),
			dashboards: z.array(z.object({ id: z.string(), migrate: z.boolean() })),
		}),
	},
	/** Original single-dashboard tickets remain valid until the source freezes or the ticket expires. */
	ticket: {
		ttl: ticketTtl,
		claims: teamClaims.extend({ dashboardId: z.string() }),
	},
	/**
	 * A dashboard staged a snapshot for the team's next epoch, see `teams.setEncryption`. It expires when the dashboard
	 * stops keeping the snapshot for Convex, see `admission.ts`.
	 */
	receipt: {
		ttl: receiptTtl,
		claims: z.object({ teamId: z.string(), dashboardId: z.string(), epoch: z.int(), baseSeq: z.int() }),
	},
	/** Convex calls the Worker's admin routes, see `middleware/01.dashboard-sync-admin.ts` */
	admin: { ttl: 60_000, claims: z.object({}) },
};

type Kind = keyof typeof tokens;
type Claims<K extends Kind> = z.infer<(typeof tokens)[K]['claims']>;

/** A verified token's claims, with when it was issued and expires in milliseconds since the epoch */
export type Token<K extends Kind> = Claims<K> & { issued: number; expires: number };
export type Ticket = Token<'team'> & { dashboardId?: string };

const key = (secret: string) => new TextEncoder().encode(secret);

export async function signToken<K extends Kind>(
	secret: string,
	kind: K,
	claims: Claims<K>,
	now = Date.now(),
): Promise<{ token: string; expires: number }> {
	// JWTs count seconds, rounded down so neither time is later than it should be
	const issued = Math.floor(now / 1000);
	const expires = Math.floor((now + tokens[kind].ttl) / 1000);
	const token = await new SignJWT(claims)
		.setProtectedHeader({ alg: 'HS256' })
		.setAudience(kind)
		.setIssuedAt(issued)
		.setExpirationTime(expires)
		.sign(key(secret));
	return { token, expires: expires * 1000 };
}

/** A token's claims, or `undefined` when it's invalid, expired, or another kind */
export async function verifyToken<K extends Kind>(
	secret: string,
	kind: K,
	token: string,
): Promise<Token<K> | undefined> {
	try {
		const { payload } = await jwtVerify(token, key(secret), {
			audience: kind,
			algorithms: ['HS256'],
			requiredClaims: ['iat', 'exp'],
		});
		const claims = tokens[kind].claims.parse(payload) as Claims<K>;
		return { ...claims, issued: payload.iat! * 1000, expires: payload.exp! * 1000 };
	} catch {
		return undefined;
	}
}

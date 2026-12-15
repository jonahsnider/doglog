// How Studio and the dashboard sync Worker talk, see `durable-objects/dashboard-sync.ts`. Each WebSocket frame is one
// MessagePack-encoded message. An update's `data` is a Loro update or snapshot, as `iv + ciphertext` when the team uses
// end-to-end encryption.
import { decode, encode } from '@msgpack/msgpack';
import { z } from 'zod';

const seq = z.int().nonnegative();
const dashboardId = z.string().min(1).max(64);
const bytes = z.instanceof(Uint8Array);

/** What devices send, validated since anyone with a ticket can send anything */
const clientMessage = z.discriminatedUnion('type', [
	z.object({ type: z.literal('subscribe'), directory: z.string(), after: z.array(seq), start: seq.optional() }),
	/** Send every update after `after`, then live updates */
	z.object({ type: z.literal('hello'), dashboardId, after: seq }),
	/** Append an update. A snapshot sets `replacesThrough` to the last update it includes, which it replaces. */
	z.object({ type: z.literal('push'), dashboardId, id: z.int(), data: bytes, replacesThrough: seq.optional() }),
	/** Admins only: stage a snapshot of every update through `baseSeq`, encoded for the team's next epoch */
	z.object({ type: z.literal('stage'), dashboardId, id: z.int(), data: bytes, baseSeq: seq }),
	/** Replace the connection's ticket before it expires */
	z.object({ type: z.literal('refresh'), ticket: z.string() }),
]);

export type ClientMessage = z.infer<typeof clientMessage>;

export type ServerMessage =
	| { type: 'more'; dashboardId: string; start: number }
	| { type: 'update'; dashboardId: string; live?: boolean; seq: number; data: Uint8Array }
	/** A page of updates through `seq` was sent, the device asks for the next with `hello` */
	| { type: 'page'; dashboardId: string; seq: number }
	/** Every update through `seq` was sent, later ones arrive as they're added */
	| { type: 'ready'; dashboardId: string; seq: number; compact: boolean }
	/** `compact` asks the device to replace the dashboard's updates with a snapshot */
	| { type: 'ack'; id: number; seq: number; compact: boolean }
	/** `receipt` proves the snapshot was staged, see `teams.setEncryption` */
	| { type: 'staged'; id: number; receipt: string }
	| { type: 'error'; id: number; code: 'rotating' | 'stale' | 'invalid' | 'forbidden' };

/** Why the Worker closed a connection */
export const closeCodes = {
	/** The membership ended, edits made under it must not be uploaded */
	revoked: 4001,
	/** The team's epoch changed, reconnect with the new epoch's codec */
	epoch: 4002,
	/** The ticket expired without a refresh */
	expired: 4003,
	/** The dashboard was deleted */
	deleted: 4004,
	/** The ticket is invalid, or the device sent something it can't */
	invalid: 4005,
} as const;

export const ticketTtl = 10 * 60_000;
/** How long Convex accepts a receipt after it's staged */
export const receiptTtl = 2 * 60_000;
/** How far apart Convex's and Cloudflare's clocks may be */
export const clockSkew = 30_000;

export function encodeMessage(message: ClientMessage | ServerMessage): Uint8Array<ArrayBuffer> {
	// Optional fields are left out rather than sent as `nil`
	return encode(message, { ignoreUndefined: true });
}

/** Returns `undefined` for anything that isn't a valid message */
export function decodeClientMessage(frame: ArrayBuffer): ClientMessage | undefined {
	try {
		return clientMessage.parse(decode(frame));
	} catch {
		return undefined;
	}
}

export function decodeServerMessage(frame: ArrayBuffer): ServerMessage {
	return decode(frame) as ServerMessage;
}

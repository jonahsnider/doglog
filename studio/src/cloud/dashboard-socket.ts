// A connection to the object that stores one team dashboard, see `cloud/worker/durable-objects/dashboard-sync.ts`.
// Convex vouches for it with a ticket, which is replaced before it expires.
import type { ConvexReactClient } from 'convex/react';
import { concatUint8Arrays } from 'uint8array-extras';
import { api } from '../../../cloud/convex/_generated/api.js';
import type { Id } from '../../../cloud/convex/_generated/dataModel';
import {
	type ClientMessage,
	decodeServerMessage,
	encodeMessage,
	type ServerMessage,
	ticketTtl,
} from '../../../cloud/worker/dashboard-sync/protocol';
import type { TeamCodec } from './team-secret';

export { closeCodes } from '../../../cloud/worker/dashboard-sync/protocol';

type Reply = Extract<ServerMessage, { id: number }>;
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

export interface DashboardSocketHandlers {
	/** The last update this device has, it's sent every one after it */
	after(): number;
	update(seq: number, data: Uint8Array): void | Promise<void>;
	/** Every update through `seq` was sent, later ones arrive as they're added */
	ready(seq: number, compact: boolean): void | Promise<void>;
	/** Called once, ex. when the network drops or the Worker refuses the ticket */
	close(code: number): void;
}

export interface DashboardSocket {
	/** Rejects if the connection closes first */
	request(message: DistributiveOmit<Extract<ClientMessage, { id: number }>, 'id'>): Promise<Reply>;
	/** Replace the ticket now, ex. so the dashboard learns an encryption change was abandoned */
	refresh(): void;
	close(): void;
}

/** How an update is sent to the Worker: its IV, if any, then its data */
export function joinEncoded({ iv, data }: { iv?: ArrayBuffer; data: ArrayBuffer }): Uint8Array<ArrayBuffer> {
	return concatUint8Arrays(iv ? [new Uint8Array(iv), new Uint8Array(data)] : [new Uint8Array(data)]);
}

export function splitEncoded(codec: TeamCodec, bytes: Uint8Array): { iv: ArrayBuffer | null; data: ArrayBuffer } {
	return codec.encrypted
		? { iv: bytes.slice(0, 12).buffer, data: bytes.slice(12).buffer }
		: { iv: null, data: bytes.slice().buffer };
}

/**
 * Connect to a team dashboard, sharing it if it's new. Frames are handled one at a time in order, so a reply to a
 * request is only handled after every update sent before it.
 */
export async function openDashboardSocket(
	client: ConvexReactClient,
	membershipId: Id<'memberships'>,
	epoch: number,
	dashboardId: string,
	handlers: DashboardSocketHandlers,
): Promise<DashboardSocket> {
	const connect = () => client.mutation(api.cloudDashboards.connect, { membershipId, epoch, dashboardId });
	const { url, ticket } = await connect();
	const socket = new WebSocket(`${url}?${new URLSearchParams({ ticket })}`);
	socket.binaryType = 'arraybuffer';
	const replies = new Map<number, { resolve: (reply: Reply) => void; reject: (error: Error) => void }>();
	let nextId = 1;
	let queue = Promise.resolve();
	let closed = false;

	const send = (message: ClientMessage) => socket.send(encodeMessage(message));
	async function refreshTicket() {
		try {
			const next = await connect();
			if (socket.readyState === WebSocket.OPEN) {
				send({ type: 'refresh', ticket: next.ticket });
			}
		} catch {
			// The connection closes once the ticket expires
		}
	}
	// Replaced before it expires, a removed member's isn't, see `cloudDashboards.connect`
	const refresh = setInterval(() => void refreshTicket(), ticketTtl / 2);

	function notifyClose(code: number) {
		if (!closed) {
			closed = true;
			handlers.close(code);
		}
	}

	async function handle(message: ServerMessage) {
		switch (message.type) {
			case 'update':
				await handlers.update(message.seq, message.data);
				return;
			case 'page':
				send({ type: 'hello', after: message.seq });
				return;
			case 'ready':
				await handlers.ready(message.seq, message.compact);
				return;
			default:
				replies.get(message.id)?.resolve(message);
				replies.delete(message.id);
		}
	}

	socket.addEventListener('open', () => send({ type: 'hello', after: handlers.after() }));
	socket.addEventListener('message', ({ data }: MessageEvent<ArrayBuffer>) => {
		const message = decodeServerMessage(data);
		queue = queue.then(() => handle(message)).catch(() => socket.close());
	});
	socket.addEventListener('close', ({ code }) => {
		clearInterval(refresh);
		for (const { reject } of replies.values()) {
			reject(new Error('Disconnected from Cloud.'));
		}
		replies.clear();
		// After the frames before it
		queue = queue.then(() => notifyClose(code));
	});

	return {
		request(message) {
			const id = nextId++;
			return new Promise<Reply>((resolve, reject) => {
				if (socket.readyState !== WebSocket.OPEN) {
					reject(new Error('Disconnected from Cloud.'));
					return;
				}
				replies.set(id, { resolve, reject });
				send({ ...message, id });
			});
		},
		refresh: () => void refreshTicket(),
		close() {
			clearInterval(refresh);
			closed = true;
			socket.close();
		},
	};
}

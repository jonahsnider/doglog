// A connection to the object that stores a team's dashboards, see `cloud/worker/durable-objects/dashboard-sync.ts`.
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
	request(message: DistributiveOmit<Extract<ClientMessage, { id: number }>, 'id' | 'dashboardId'>): Promise<Reply>;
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

interface Channel {
	handlers: DashboardSocketHandlers;
	ready: boolean;
	queue: Promise<void>;
	resume?: (start: number) => void;
}
interface Pending {
	channel: Channel;
	resolve(reply: Reply): void;
	reject(error: Error): void;
}

/** One socket and renewal per team. Each dashboard processes its own updates and replies in order. */
export function teamSocket(client: ConvexReactClient, membershipId: Id<'memberships'>, epoch: number) {
	const connect = (dashboardIds: string[]) =>
		client.mutation(api.cloudDashboards.connect, { membershipId, epoch, dashboardIds });
	let channels = new Map<string, Channel>();
	let socket: WebSocket | undefined;
	let timer: ReturnType<typeof setInterval> | undefined;
	let nextId = 0;
	const replies = new Map<number, Pending>();
	let pending: string[] = [];
	let refreshing = false;
	function send(message: ClientMessage) {
		if (socket?.readyState !== WebSocket.OPEN) {
			throw new Error('Disconnected from Cloud.');
		}
		socket.send(encodeMessage(message));
	}
	function disconnect(code: number) {
		const previous = channels;
		channels = new Map();
		pending = [];
		clearInterval(timer);
		socket?.close();
		socket = undefined;
		for (const reply of replies.values()) {
			reply.reject(new Error('Disconnected from Cloud.'));
		}
		replies.clear();
		for (const channel of previous.values()) {
			void channel.queue.then(() => channel.handlers.close(code));
		}
	}

	async function renew() {
		if (refreshing || !socket) {
			return;
		}
		refreshing = true;
		const current = socket;
		try {
			const { ticket } = await connect([]);
			if (socket === current) {
				send({ type: 'refresh', ticket });
			}
		} catch {
			// The Worker closes the connection when its ticket expires.
		} finally {
			refreshing = false;
		}
	}

	function receive(message: ServerMessage) {
		const reply = 'id' in message ? replies.get(message.id) : undefined;
		const channel = 'id' in message ? reply?.channel : channels.get(message.dashboardId);
		if (!channel) {
			return;
		}
		const current = channels;
		channel.queue = channel.queue
			.then(async () => {
				if (current !== channels) {
					return;
				}
				switch (message.type) {
					case 'more':
						return channel.resume?.(message.start);
					case 'update':
						// Broadcasts before the last page are included in the catch-up stream.
						if (message.live !== true || channel.ready) {
							await channel.handlers.update(message.seq, message.data);
						}
						return;
					case 'page':
						send({ type: 'hello', dashboardId: message.dashboardId, after: message.seq });
						return;
					case 'ready':
						channel.ready = true;
						channel.resume = undefined;
						await channel.handlers.ready(message.seq, message.compact);
						return;
					default:
						replies.delete(message.id);
						return reply?.resolve(message);
				}
			})
			.catch(() => {
				if (current === channels) {
					disconnect(0);
				}
			});
	}

	async function subscribe() {
		const current = channels;
		const ids = pending;
		pending = [];
		if (ids.length === 0) {
			return;
		}
		try {
			const { url, ticket, directory } = await connect(ids);
			if (current !== channels) {
				return;
			}
			if (directory === undefined) {
				throw new Error('Missing dashboard directory.');
			}
			if (!socket) {
				const ws = new WebSocket(`${url}?${new URLSearchParams({ ticket })}`);
				socket = ws;
				ws.binaryType = 'arraybuffer';
				ws.addEventListener('message', ({ data }: MessageEvent<ArrayBuffer>) => {
					if (socket === ws) {
						receive(decodeServerMessage(data));
					}
				});
				ws.addEventListener('close', ({ code }) => {
					if (socket === ws) {
						disconnect(code);
					}
				});
				timer = setInterval(() => void renew(), ticketTtl / 2);
			}
			const subscribeBatch = (start = 0) => {
				if (current === channels) {
					send({
						type: 'subscribe',
						directory,
						start,
						after: ids.map((id) => channels.get(id)?.handlers.after() ?? 0),
					});
				}
			};
			for (const id of ids) {
				const channel = channels.get(id);
				if (channel) {
					channel.resume = subscribeBatch;
				}
			}
			if (socket.readyState === WebSocket.CONNECTING) {
				socket.addEventListener('open', () => subscribeBatch(), { once: true });
			} else {
				subscribeBatch();
			}
		} catch {
			if (current === channels) {
				disconnect(0);
			}
		}
	}

	return (dashboardId: string, handlers: DashboardSocketHandlers): DashboardSocket => {
		const channel: Channel = { handlers, ready: false, queue: Promise.resolve() };
		channels.set(dashboardId, channel);
		if (pending.length === 0) {
			queueMicrotask(() => void subscribe());
		}
		pending.push(dashboardId);
		return {
			request(message) {
				return new Promise<Reply>((resolve, reject) => {
					if (channels.get(dashboardId) !== channel) {
						throw new Error('Disconnected from Cloud.');
					}
					const id = nextId++;
					send({ ...message, id, dashboardId });
					replies.set(id, { channel, resolve, reject });
				});
			},
			refresh: () => void renew(),
			close() {
				if (channels.get(dashboardId) !== channel) {
					return;
				}
				channels.delete(dashboardId);
				if (channels.size === 0) {
					disconnect(0);
				}
			},
		};
	};
}

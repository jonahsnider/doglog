import type { ConvexReactClient } from 'convex/react';
import type { ConvexClient } from 'convex/browser';

import type { FunctionReturnType } from 'convex/server';
import * as z from 'zod';
import { api } from '../../../cloud/convex/_generated/api';
import type { TeamCodec } from '@/cloud/codec';
import type { RelayStats } from './state';

type Client = ConvexReactClient | ConvexClient;
export type Pair = FunctionReturnType<typeof api.relay.connections>[number];

const servers = z.object({
	iceServers: z.array(z.object({ urls: z.array(z.string()), username: z.string(), credential: z.string() })),
});
const stun = [{ urls: 'stun:stun.cloudflare.com:3478' }];
async function turnServers(client: Client, pair: Pair, peer: string, token?: string) {
	const { url, ticket } = await client.mutation(api.relay.turnTicket, { id: pair.id, peer, token });
	const response = await fetch(url, {
		method: 'POST',
		headers: { Authorization: `Bearer ${ticket}` },
		redirect: 'error',
		signal: AbortSignal.timeout(12000),
	});
	if (!response.ok) {
		throw new Error('Relay service unavailable');
	}
	return servers.parse(await response.json()).iceServers;
}

// Bind the SDP (including DTLS fingerprints) to this pair, direction and route.
function signalContext(pair: Pair, type: 'offer' | 'answer') {
	return ['relay', pair.linkId, pair.id, pair.provider, pair.viewer, pair.turn, type].join(':');
}
export async function encodeSignal(codec: TeamCodec, purpose: string, sdp: string) {
	const { iv, data } = await codec.encode(purpose, new TextEncoder().encode(sdp));
	if (!iv) {
		return data;
	}
	const bytes = new Uint8Array(iv.byteLength + data.byteLength);
	bytes.set(new Uint8Array(iv));
	bytes.set(new Uint8Array(data), iv.byteLength);
	return bytes.buffer;
}
export async function decodeSignal(codec: TeamCodec, purpose: string, bytes: ArrayBuffer) {
	return new TextDecoder().decode(
		await codec.decode(
			purpose,
			codec.encrypted ? { iv: bytes.slice(0, 12), data: bytes.slice(12) } : { iv: null, data: bytes },
		),
	);
}

/** Send one description containing all candidates instead of a write for every network interface. */
async function description(pc: RTCPeerConnection) {
	await pc.setLocalDescription();
	if (pc.iceGatheringState !== 'complete') {
		await new Promise<void>((resolve) => {
			const finish = () => {
				clearTimeout(timeout);
				pc.onicegatheringstatechange = null;
				resolve();
			};
			const timeout = setTimeout(finish, 4000);
			pc.onicegatheringstatechange = () => {
				if (pc.iceGatheringState === 'complete') {
					finish();
				}
			};
		});
	}
	return pc.localDescription?.sdp;
}

function monitor(pc: RTCPeerConnection, viewing: boolean, report: (stats: Partial<RelayStats>) => void) {
	let last = performance.now();
	let previous = 0;
	async function sample() {
		if (pc.connectionState === 'closed') {
			return;
		}
		const stats = await pc.getStats();
		if (pc.signalingState === 'closed') {
			return;
		}
		// Several nominated candidate pairs may coexist. Count the data channel once.
		let bytes: number | undefined;
		let rttMs: number | undefined;
		stats.forEach(
			(entry: {
				type: string;
				state?: string;
				nominated?: boolean;
				currentRoundTripTime?: number;
				bytesReceived?: number;
				bytesSent?: number;
			}) => {
				if (entry.type === 'data-channel' && entry.state === 'open') {
					bytes = viewing ? entry.bytesReceived : entry.bytesSent;
				}
				if (
					entry.type === 'candidate-pair' &&
					entry.nominated === true &&
					entry.state === 'succeeded' &&
					entry.currentRoundTripTime !== undefined
				) {
					rttMs = entry.currentRoundTripTime * 1000;
				}
			},
		);
		const now = performance.now();
		const bytesPerSecond =
			bytes === undefined ? undefined : (Math.max(0, bytes - previous) * 1000) / Math.max(1, now - last);
		report({ bytesPerSecond, rttMs });
		previous = bytes ?? 0;
		last = now;
	}
	return setInterval(() => void sample().catch(() => {}), 2000);
}

type Options = {
	client: Client;
	token?: string;
	codec: TeamCodec;
	peer: string;
	attach: (channel: RTCDataChannel, report: (stats: Partial<RelayStats>) => void) => () => void;
	report: (stats: Partial<RelayStats>) => void;
	failed: (turn: boolean) => void;
};

/** Viewer offers first. Both peers keep the active channel until its replacement opens. */
export function negotiate(initial: Pair, { client, codec, peer, token, attach, report, failed }: Options) {
	const { id } = initial;
	const viewing = peer === initial.viewer;
	const write = (change: { offer?: ArrayBuffer; answer?: ArrayBuffer; accept?: true; turn?: true; connected?: true }) =>
		client.mutation(api.relay.update, { id, peer, token, ...change });
	let active: RTCPeerConnection | undefined;
	let pending: RTCPeerConnection | undefined;
	let detach: (() => void) | undefined;
	let stats: ReturnType<typeof setInterval> | undefined;
	let deadline: ReturnType<typeof setTimeout> | undefined;
	let renewal: ReturnType<typeof setTimeout> | undefined;
	let closed = false;
	let lastStep = '';
	let current = initial;
	let sequence = Promise.resolve();
	function stop() {
		closed = true;
		clearTimeout(deadline);
		clearTimeout(renewal);
		clearInterval(stats);
		detach?.();
		pending?.close();
		active?.close();
	}
	function fail() {
		if (closed) {
			return;
		}
		stop();
		failed(current.turn);
	}
	function timeout() {
		if (closed) {
			return;
		}
		if (viewing && !current.turn && current.offer && !active) {
			pending?.close();
			pending = undefined;
			deadline = setTimeout(fail, 15000);
			void write({ turn: true }).catch(fail);
		} else {
			fail();
		}
	}
	function arm(ms: number) {
		clearTimeout(deadline);
		deadline = setTimeout(timeout, ms);
	}
	function open(pc: RTCPeerConnection, channel: RTCDataChannel, turn: boolean) {
		if (closed || pc !== pending) {
			return;
		}
		clearTimeout(deadline);
		clearInterval(stats);
		const old = active;
		active = pc;
		pending = undefined;
		detach?.();
		old?.close();
		channel.addEventListener('close', () => {
			// The other peer can switch first. Let the replacement finish or hit its own deadline.
			if (active === pc && !pending) {
				fail();
			}
		});
		report({ relayed: turn });
		stats = monitor(pc, viewing, report);
		detach = attach(channel, report);
		if (viewing) {
			void write({ connected: true }).catch(fail);
			if (turn) {
				renewal = setTimeout(() => {
					if (!closed) {
						void write({ turn: true }).catch(fail);
					}
				}, 540000);
			}
		}
	}
	async function advance(pair: Pair) {
		if (closed) {
			return;
		}
		if (!pair.accepted) {
			if (!viewing) {
				await write({ accept: true });
			}
			return;
		}
		if (pair.connected) {
			return;
		}

		if (viewing && pair.offer) {
			if (pair.answer && pending) {
				const pc = pending;
				const sdp = await decodeSignal(codec, signalContext(pair, 'answer'), pair.answer);
				if (!closed && pc === pending) {
					await pc.setRemoteDescription({ type: 'answer', sdp });
				}
			}
			return;
		}
		if (!viewing && (!pair.offer || pair.answer)) {
			return;
		}
		arm(pair.turn ? 30000 : 20000);
		pending?.close();
		const iceServers = pair.turn ? await turnServers(client, pair, peer, token) : stun;
		return createPeer(pair, iceServers);
	}
	async function createPeer(pair: Pair, iceServers: RTCIceServer[]) {
		if (closed || pair.turn !== current.turn) {
			return;
		}
		const pc = new RTCPeerConnection({ iceServers, iceTransportPolicy: pair.turn ? 'relay' : 'all' });
		pending = pc;
		const channel = pc.createDataChannel('relay', { negotiated: true, id: 0, ordered: true });
		channel.addEventListener('open', () => open(pc, channel, pair.turn));
		pc.onconnectionstatechange = () => {
			if (pc.connectionState !== 'failed' || closed) {
				return;
			}
			if (pc === active && !pending) {
				fail();
			} else if (viewing && pc === pending && current.offer) {
				timeout();
			}
		};
		if (!viewing && pair.offer) {
			await pc.setRemoteDescription({
				type: 'offer',
				sdp: await decodeSignal(codec, signalContext(pair, 'offer'), pair.offer),
			});
		}
		const sdp = await description(pc);
		if (closed || sdp === undefined || pc !== pending) {
			return;
		}
		const type = viewing ? 'offer' : 'answer';
		const bytes = await encodeSignal(codec, signalContext(pair, type), sdp);
		if (closed || pc !== pending) {
			return;
		}
		await write(viewing ? { offer: bytes } : { answer: bytes });
		if (!closed && viewing && pending === pc) {
			arm(pair.turn ? 20000 : 8000);
		}
	}
	function update(pair: Pair) {
		current = pair;
		const step = [pair.turn, pair.accepted, Boolean(pair.offer), Boolean(pair.answer), pair.connected].join('/');
		if (step === lastStep) {
			return;
		}
		lastStep = step;
		sequence = sequence.then(() => advance(pair)).catch(fail);
	}
	arm(30000);
	update(initial);
	return { update, stop };
}

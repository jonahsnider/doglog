import { decode, encode } from '@msgpack/msgpack';
import * as z from 'zod';
import { isStudioEntry } from '@/data/samples';

export const maxTopics = 32768;
export function visible(name: string) {
	return name.startsWith('/') && !isStudioEntry(name) && !/^\/CameraPublisher\/.+\/streams$/u.test(name);
}
export const topicName = z.string().max(4096).refine(visible);

// Keep messages below SCTP's common fragmentation limits. Ordered delivery lets
// us finish one batch before starting the next, with no fragment IDs.
const fragmentSize = 16 * 1024;
const maxBatchBytes = 8 * 1024 * 1024;
const highWater = 512 * 1024;

export function telemetryChannel(
	channel: RTCDataChannel,
	receive: (message: unknown) => void,
	tick: () => void,
	cleanup: () => void,
	controlOnly = false,
) {
	channel.binaryType = 'arraybuffer';
	let lastReceived = performance.now();
	let closed = false;
	let parts: Uint8Array[] = [];
	let size = 0;
	let outgoing: Uint8Array | undefined;

	function drain() {
		while (outgoing && channel.bufferedAmount < highWater) {
			const length = Math.min(fragmentSize - 1, outgoing.length);
			const fragment = new Uint8Array(length + 1);
			fragment[0] = Number(length < outgoing.length);
			fragment.set(outgoing.subarray(0, length), 1);
			channel.send(fragment);
			outgoing = fragment[0] ? outgoing.subarray(length) : undefined;
		}
	}

	function send(packet: unknown) {
		if (closed) {
			return;
		}
		try {
			if (outgoing || channel.bufferedAmount >= highWater) {
				fail();
				return;
			}
			outgoing = encode(packet);
			if (outgoing.length > maxBatchBytes) {
				fail();
				return;
			}
			drain();
		} catch {
			fail();
		}
	}

	function message({ data }: MessageEvent<unknown>) {
		try {
			if (!(data instanceof ArrayBuffer) || data.byteLength < 2 || data.byteLength > fragmentSize) {
				fail();
				return;
			}
			const flag = new Uint8Array(data)[0];
			const bytes = new Uint8Array(data, 1);
			size += bytes.length;
			if (size > (controlOnly ? 256 * 1024 : maxBatchBytes)) {
				fail();
				return;
			}
			if (flag === 1 && data.byteLength === fragmentSize) {
				parts.push(bytes);
				return;
			}
			if (flag !== 0) {
				fail();
				return;
			}
			let payload = bytes;
			if (parts.length > 0) {
				payload = new Uint8Array(size);
				let offset = 0;
				for (const part of parts) {
					payload.set(part, offset);
					offset += part.length;
				}
				payload.set(bytes, offset);
				parts = [];
			}
			size = 0;
			lastReceived = performance.now();
			receive(
				decode(payload, {
					maxArrayLength: 262144,
					maxMapLength: 4096,
					maxBinLength: maxBatchBytes,
					maxStrLength: maxBatchBytes,
					maxExtLength: 0,
				}),
			);
		} catch {
			fail();
		}
	}

	function stop() {
		if (closed) {
			return;
		}
		closed = true;
		clearInterval(timer);
		channel.removeEventListener('close', stop);
		channel.removeEventListener('error', fail);
		channel.removeEventListener('message', message);
		cleanup();
	}
	function fail() {
		stop();
		channel.close();
	}
	const timer = setInterval(
		() => {
			if (performance.now() - lastReceived > 10000) {
				fail();
				return;
			}
			try {
				drain();
				tick();
			} catch {
				fail();
			}
		},
		controlOnly ? 20 : 1000,
	);
	channel.addEventListener('close', stop);
	channel.addEventListener('error', fail);
	channel.addEventListener('message', message);
	return { send, stop, fail, blocked: () => Boolean(outgoing) || channel.bufferedAmount >= highWater };
}

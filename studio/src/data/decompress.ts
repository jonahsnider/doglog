import { Decompress } from 'fzstd';
import { isZstd } from '@/data/compressed-log';
import { XzReadableStream } from 'xz-decompress';

export function decompressStream(input: ReadableStream<Uint8Array>, header: Uint8Array): ReadableStream<Uint8Array> {
	if (!isZstd(header)) {
		return new XzReadableStream(input);
	}
	const decoder = new Decompress();
	return input.pipeThrough(
		new TransformStream<Uint8Array, Uint8Array>({
			start(controller) {
				decoder.ondata = (bytes) => controller.enqueue(bytes);
			},
			transform(chunk) {
				decoder.push(chunk);
			},
			flush() {
				decoder.push(new Uint8Array(), true);
			},
		}),
	);
}

/** Decompress a log, keeping what was read before an error since a robot that loses power cuts the file off */
export async function decompress(compressed: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
	const chunks: Uint8Array[] = [];
	try {
		await decompressStream(new Blob([compressed]).stream(), compressed).pipeTo(
			new WritableStream({ write: (chunk) => void chunks.push(chunk) }),
		);
	} catch {
		// The rest is parsed like an uncompressed log that was cut off
	}
	const bytes = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.byteLength, 0));
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return bytes;
}

import { expect, test } from 'vite-plus/test';
import { zstdCompressSync } from 'node:zlib';
import { decompress, decompressStream } from '@/data/decompress';
import { syntheticLog } from '@/data/synthetic-log';

test('read concatenated Zstd frames across download boundaries', async () => {
	const original = syntheticLog(1024 * 1024);
	const expected = Buffer.from(original);
	const split = 512 * 1024;
	const bytes = new Uint8Array(
		Buffer.concat([zstdCompressSync(original.subarray(0, split)), zstdCompressSync(original.subarray(split))]),
	);
	expect(Buffer.from(await decompress(bytes)).equals(expected)).toBe(true);
	const input = new ReadableStream<Uint8Array>({
		start(controller) {
			for (let i = 0; i < bytes.length; i += 7919) {
				controller.enqueue(bytes.subarray(i, i + 7919));
			}
			controller.close();
		},
	});
	const decoded = await new Response(decompressStream(input, bytes)).arrayBuffer();
	expect(Buffer.from(decoded).equals(expected)).toBe(true);
});

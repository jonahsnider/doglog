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

test('read an XZ-compressed WPILOG header from the xz CLI', async () => {
	const bytes = Buffer.from(
		'/Td6WFoAAATm1rRGBMAQDCEBFgAAAAAAAAAAAHuwVCgBAAtXUElMT0cAAQAAAAAAKDXb2jdToUsAASwMrpIBEB+2830BAAAAAARZWg==',
		'base64',
	);
	expect(Buffer.from(await decompress(bytes)).toString('hex')).toBe('5750494c4f47000100000000');
});

test('keep a readable prefix when a Zstd recording is cut off', async () => {
	const original = syntheticLog(1024 * 1024);
	const truncated = zstdCompressSync(original).subarray(0, -40);
	const prefix = await decompress(truncated);
	expect(prefix.length).toBeGreaterThan(0);
	expect(prefix.length).toBeLessThan(original.length);
	expect(Buffer.from(prefix).equals(original.subarray(0, prefix.length))).toBe(true);
});

import { expect, test } from 'vite-plus/test';
import { zstdDecompressSync } from 'node:zlib';
import { compressRecording } from '@/data/compress-recording';
import { decompress } from '@/data/decompress';
import { hasWpilogMagic } from '@/data/fetch-log';
import { syntheticLog } from '@/data/synthetic-log';

test('standard Zstd and Studio restore every byte of a multi-frame export', async () => {
	const original = syntheticLog(5 * 1024 * 1024);
	const file = await compressRecording(new Blob([original]));
	const bytes = new Uint8Array(await file.arrayBuffer());
	expect(hasWpilogMagic(bytes)).toBe(true);
	expect(bytes.length).toBeLessThan(original.length);
	const expected = Buffer.from(original);
	expect(zstdDecompressSync(bytes).equals(expected)).toBe(true);
	expect(Buffer.from(await decompress(bytes)).equals(expected)).toBe(true);
});

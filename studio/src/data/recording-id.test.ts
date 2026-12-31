import { createHash } from 'node:crypto';
import { expect, test } from 'vite-plus/test';
import { identifyBytes, identifyFile, identifyStream, RecordingHasher } from './recording-id';

const block = 4 * 1024 * 1024;
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest();

function recording(length: number) {
	return Uint8Array.from({ length }, (_, index) => (index * 31 + (index >> 12)) % 251);
}

test('a recording has the same ID however it is read, which saved references depend on', async () => {
	const bytes = recording(2 * block + 100);
	const digests = [0, 1, 2].map((index) => sha256(bytes.subarray(index * block, (index + 1) * block)));
	const id = `r1-${sha256(Buffer.concat(digests)).toString('hex')}`;

	expect(await identifyBytes(bytes)).toBe(id);
	expect(await identifyFile(new File([bytes], 'renamed.wpilog'))).toBe(id);
	const hasher = new RecordingHasher();
	for (let offset = 0; offset < bytes.length; offset += 999_983) {
		hasher.push(bytes.subarray(offset, offset + 999_983));
	}
	expect(await hasher.finish()).toBe(id);
});

test('recordings that differ by one byte or by where they end have different IDs', async () => {
	const bytes = recording(block);
	const changed = bytes.slice();
	changed[block / 2]! ^= 1;
	const ids = await Promise.all(
		[bytes, changed, bytes.subarray(1), new Uint8Array()].map((item) => identifyBytes(item)),
	);
	expect(new Set(ids).size).toBe(4);
});

test('a buffer transferred while it is hashed has no ID instead of a wrong one', async () => {
	const bytes = recording(3 * block);
	const id = identifyBytes(bytes);
	structuredClone(bytes, { transfer: [bytes.buffer] });
	expect(await id).toBeUndefined();
});

test('a download is identified once its parser reads all of it, and not when it stops early', async () => {
	const bytes = recording(1000);
	const input = () => new File([bytes], 'log').stream();
	const complete = identifyStream(input());
	expect(new Uint8Array(await new Response(complete.stream).arrayBuffer())).toEqual(bytes);
	expect(await complete.id()).toBe(await identifyBytes(bytes));

	const partial = identifyStream(input());
	await partial.stream.cancel();
	expect(await partial.id()).toBeUndefined();
});

import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { assert, expect, test } from 'vite-plus/test';
import { fetchLog } from './fetch-log';

const capture = readFileSync(new URL('./fixtures/hoot-c21.hoot', import.meta.url));

async function download(bytes: Uint8Array, path: string) {
	const server = createServer((_, response) => {
		response.write(bytes.subarray(0, 71));
		setImmediate(() => {
			response.end(bytes.subarray(71));
		});
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	try {
		const address = server.address();
		assert(address !== null && typeof address !== 'string');
		const result = await fetchLog(`http://127.0.0.1:${address.port}/${path}`);
		if (!result.ok) {
			return result.error.kind;
		}
		const { initial, reader } = result.log;
		const chunks = [initial];
		// oxlint-disable-next-line no-await-in-loop -- Read the download in order.
		for (let next = await reader?.read(); next && !next.done; next = await reader!.read()) {
			chunks.push(next.value);
		}
		return Buffer.concat(chunks);
	} finally {
		server.close();
		server.closeAllConnections();
	}
}

test('keeps all HOOT bytes when a download URL has no extension', async () => {
	expect(await download(capture, 'download?sig=123')).toEqual(capture);
});

test('a .hoot extension does not bypass validation of the header and payload', async () => {
	const unsupported = Uint8Array.from(capture);
	unsupported[71] = 1;
	expect(await download(unsupported, 'log.hoot')).toBe('invalid-log');
	expect(await download(capture.subarray(0, 80), 'log.hoot')).toBe('invalid-log');
});

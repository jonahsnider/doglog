import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { assert, expect, test } from 'vite-plus/test';
import { fetchLog } from './fetch-log';

const hasParser = (name: string) => name.toLowerCase() === 'drive.csv';
const capture = readFileSync(new URL('./fixtures/hoot-c21.hoot', import.meta.url));

async function download(
	bytes: Uint8Array,
	path: string,
	options?: {
		hasParser: (name: string) => boolean;
		headers?: Record<string, string>;
		status?: number;
	},
) {
	const server = createServer((_, response) => {
		response.writeHead(options?.status ?? 200, options?.headers);
		response.write(bytes.subarray(0, 71));
		setImmediate(() => {
			response.end(bytes.subarray(71));
		});
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	try {
		const address = server.address();
		assert(address !== null);
		assert(typeof address !== 'string');
		const result = await fetchLog(
			`http://127.0.0.1:${address.port}/${path}`,
			options && { hasParser: options.hasParser, signal: new AbortController().signal },
		);
		if (!result.ok) {
			return result.error.kind;
		}
		if ('stream' in result.log) {
			return Buffer.from(await new Response(result.log.stream).arrayBuffer());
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

test('blocks HOOT downloads even when a URL has no extension', async () => {
	expect(await download(capture, 'download?sig=123')).toBe('hoot');
});

test('blocks unknown HOOT versions by name without misidentifying other downloads', async () => {
	const unsupported = Uint8Array.from(capture);
	unsupported[71] = 1;
	expect(await download(unsupported, 'log.HOOT')).toBe('hoot');
	expect(await download(capture.subarray(0, 80), 'download')).toBe('invalid-log');
});

test('uses the server filename and delivers the original recording exactly once', async () => {
	const bytes = Buffer.from('time,speed\n1,2\n'.repeat(30));

	expect(
		await download(bytes, 'download?sig=secret', {
			hasParser,
			headers: { 'Content-Disposition': 'attachment; filename="drive.CSV"' },
		}),
	).toEqual(bytes);
	expect(
		await download(bytes, 'drive.CSV', {
			hasParser,
			headers: { 'Content-Disposition': 'attachment; filename="drive.txt"' },
		}),
	).toBe('invalid-log');
});

test('only a matching parser can open a HOOT download', async () => {
	expect(await download(capture, 'log.HOOT', { hasParser: (name) => name === 'log.HOOT' })).toEqual(capture);
	expect(await download(capture, 'log.HOOT', { hasParser: (name) => name.endsWith('.csv') })).toBe('hoot');
});

test('rejects login pages and HTTP errors even when a parser claims the suffix', async () => {
	const body = Buffer.from('Sign in');

	expect(await download(body, 'drive.csv', { hasParser, headers: { 'Content-Type': 'text/html' } })).toBe('html');
	expect(await download(body, 'drive.csv', { hasParser, status: 403 })).toBe('auth');
	expect(await download(body, 'drive.csv', { hasParser, status: 404 })).toBe('http');
});

test('hands off a matching stream before the server finishes the header probe', async () => {
	const server = createServer((_, response) => {
		response.writeHead(200, { 'Content-Length': '100' });
		response.write('t');
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	try {
		const address = server.address();
		assert(address !== null);
		assert(typeof address !== 'string');
		const controller = new AbortController();
		const result = await fetchLog(`http://127.0.0.1:${address.port}/drive.CSV?sig=secret`, {
			hasParser,
			signal: AbortSignal.any([controller.signal, AbortSignal.timeout(2000)]),
		});
		assert(result.ok);
		assert('stream' in result.log);
		expect(result.log.fileName).toBe('drive.CSV');
		expect(result.log.totalBytes).toBe(100);
		const reader = result.log.stream.getReader();
		expect((await reader.read()).value).toEqual(new TextEncoder().encode('t'));
		controller.abort();
		await expect(reader.read()).rejects.toMatchObject({ name: 'AbortError' });
	} finally {
		server.close();
		server.closeAllConnections();
	}
});

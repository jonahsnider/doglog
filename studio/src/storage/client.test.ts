import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type RequestListener } from 'node:http';
import { text } from 'node:stream/consumers';
import { expect, test } from 'vite-plus/test';
import { checkConnection } from './check';
import { S3Storage } from './client';
import type { S3Connection } from './connection';

async function withStorage(handle: RequestListener, run: (connection: S3Connection) => Promise<void>): Promise<void> {
	const server = createServer(handle);
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	try {
		const address = server.address();
		if (address === null || typeof address === 'string') {
			throw new Error('Expected TCP test server.');
		}
		await run({
			kind: 's3',
			provider: 'other',
			endpoint: `http://127.0.0.1:${address.port}`,
			region: 'us-east-1',
			bucket: 'logs',
			root: 'team',
			accessKeyId: 'test-key',
			secretAccessKey: 'test-secret',
		});
	} finally {
		const closed = once(server, 'close');
		server.close();
		server.closeAllConnections();
		await closed;
	}
}

test.skipIf(STUDIO_NATIVE)('never deletes the source when a copy returns an error inside a 200 response', async () => {
	const requests: { method: string | undefined; source: string | string[] | undefined }[] = [];
	const replies = new Map<string | undefined, string>([
		['GET', '<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>'],
		['PUT', '<Error><Code>AccessDenied</Code><Message>Copy denied</Message></Error>'],
	]);
	await withStorage(
		(request, response) => {
			requests.push({ method: request.method, source: request.headers['x-amz-copy-source'] });
			response.end(replies.get(request.method));
		},
		async (connection) => {
			await expect(new S3Storage(connection).rename('log #1.wpilog', 'log #2.wpilog')).rejects.toMatchObject({
				code: 'AccessDenied',
			});
		},
	);
	expect(requests.find(({ method }) => method === 'PUT')?.source).toBe('/logs/team/log%20%231.wpilog');
	expect(requests.some(({ method }) => method === 'DELETE')).toBe(false);
});

test.skipIf(STUDIO_NATIVE)('signs the provider-specific CORS XML with a checksum matching the body', async () => {
	let received: { body: string; checksum: unknown; authorization: string | undefined } | undefined;
	await withStorage(
		(request, response) => {
			void text(request).then((body) => {
				received = {
					body,
					checksum: request.headers['x-amz-checksum-sha256'],
					authorization: request.headers.authorization,
				};
				return response.end();
			});
		},
		async (connection) => {
			await new S3Storage({ ...connection, provider: 'gcs', region: 'auto' }).allowBrowsers();
		},
	);
	expect(received?.body).toMatch(/^<CorsConfig>.*<\/CorsConfig>$/u);
	expect(received?.checksum).toBe(createHash('sha256').update(received!.body).digest('base64'));
	expect(received?.authorization).toContain('x-amz-checksum-sha256');
});

test.skipIf(STUDIO_NATIVE)('read-only storage still lists and opens logs without issuing writes', async () => {
	const replies = [
		'<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>team/run.wpilog</Key><Size>3</Size></Contents></ListBucketResult>',
		'log',
	];
	const methods: string[] = [];
	await withStorage(
		(request, response) => {
			methods.push(request.method!);
			response.end(replies.shift());
		},
		async (connection) => {
			const storage = new S3Storage({ ...connection, restriction: 'read-only' });
			expect(await storage.list()).toMatchObject([{ path: 'run.wpilog' }]);
			expect(new TextDecoder().decode(await storage.read('run.wpilog'))).toBe('log');
			await expect(storage.write('new', new Uint8Array())).rejects.toThrow('read-only');
			await expect(storage.remove('run.wpilog')).rejects.toThrow('read-only');
			await expect(storage.rename('run.wpilog', 'other')).rejects.toThrow('read-only');
		},
	);
	expect(methods).toEqual(['GET', 'GET']);
});

test.skipIf(STUDIO_NATIVE)('delete restrictions allow writes but prevent a partial move', async () => {
	const methods: string[] = [];
	await withStorage(
		(request, response) => {
			methods.push(request.method!);
			response.end();
		},
		async (connection) => {
			const storage = new S3Storage({ ...connection, restriction: 'no-delete' });
			await storage.write('new', new Uint8Array([1]));
			await expect(storage.rename('new', 'other')).rejects.toThrow('uploads');
		},
	);
	expect(methods).toEqual(['PUT']);
});

const listReply = { status: 200, body: '<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>' };
test.skipIf(STUDIO_NATIVE)(
	'choosing read-only lists files without probing writes or changing bucket settings',
	async () => {
		const methods: string[] = [];
		await withStorage(
			(request, response) => {
				methods.push(request.method!);
				response.end(listReply.body);
			},
			async (connection) => {
				await expect(checkConnection({ ...connection, restriction: 'read-only' })).resolves.toMatchObject({ ok: true });
			},
		);
		expect(methods).toEqual(['GET']);
	},
);

const denied = { status: 403, body: '<Error><Code>AccessDenied</Code><Message>Access denied</Message></Error>' };

test.skipIf(STUDIO_NATIVE).each([
	{ step: 'write', restriction: 'read-only', replies: [listReply, denied] },
	{
		step: 'delete',
		restriction: 'no-delete',
		replies: [
			listReply,
			{ status: 200, body: '' },
			{ status: 200, body: 'DogLog Studio connection check' },
			listReply,
			denied,
		],
	},
	{
		step: 'write',
		restriction: undefined,
		replies: [
			listReply,
			{ status: 400, body: '<Error><Code>InvalidRequest</Code><Message>Invalid request</Message></Error>' },
		],
	},
])('a failed $step check sets restriction to $restriction', async ({ step, restriction, replies }) => {
	await withStorage(
		(_request, response) => {
			const { status, body } = replies.shift()!;
			response.writeHead(status).end(body);
		},
		async (connection) => {
			await expect(checkConnection(connection)).resolves.toMatchObject({ ok: false, step, restriction });
		},
	);
});

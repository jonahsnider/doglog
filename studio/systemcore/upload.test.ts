import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vite-plus/test';
import { uploadFinished } from './upload';

function bucket(name: string) {
	const first = new AbortController();
	const attempts: number[] = [];
	const parts: Buffer[] = [];
	let completed = false;
	let condition: string | undefined;
	const server = createServer((req, res) => {
		const url = new URL(req.url!, 'http://localhost');
		const chunks: Buffer[] = [];
		req.on('data', (chunk: Buffer) => {
			chunks.push(chunk);
		});
		req.on('end', () => {
			if (req.method === 'GET') {
				res.end('<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>');
				return;
			}
			if (url.pathname !== `/test/logs/2027/CAPH/Q12/${name}`) {
				res.writeHead(400).end();
				return;
			}
			if (url.searchParams.has('uploads')) {
				res.end('<InitiateMultipartUploadResult><UploadId>abc</UploadId></InitiateMultipartUploadResult>');
				return;
			}
			if (url.searchParams.has('partNumber')) {
				const part = Number(url.searchParams.get('partNumber'));
				attempts.push(part);
				if (part === 2 && !first.signal.aborted) {
					first.abort();
					res.destroy();
					return;
				}
				parts.push(Buffer.concat(chunks));
				res.setHeader('ETag', `"part${part}"`);
				res.end();
				return;
			}
			condition = req.headers['if-none-match'];
			completed = true;
			res.end('<CompleteMultipartUploadResult><ETag>"done"</ETag></CompleteMultipartUploadResult>');
		});
	});
	return { server, attempts, parts, first, condition: () => condition, completed: () => completed };
}
test.each([
	['aws', 'WPILIB_20270315_143000_CAPH_Q12.2.wpilog.zst'],
	['gcs', 'WPILIB_20270315_143000_CAPH_Q12.wpilog'],
] as const)(
	'%s: an interrupted upload resumes from the last complete part and leaves the original log alone',
	async (provider, name) => {
		const dir = mkdtempSync(join(tmpdir(), 'systemcore-upload-'));
		const file = join(dir, name);
		const content = Buffer.alloc(8 * 1024 * 1024 + 8, 65);
		writeFileSync(file, content);
		utimesSync(file, 1, 1);
		const db = new DatabaseSync(':memory:');
		const { server, attempts, parts, first, condition, completed } = bucket(name);
		try {
			server.listen(0, '127.0.0.1');
			await once(server, 'listening');
			const address = server.address();
			assert.ok(address !== null);
			assert.ok(typeof address !== 'string');
			const run = (signal: AbortSignal) =>
				uploadFinished(
					new Map([['USB', dir]]),
					{
						kind: 's3',
						provider,
						endpoint: `http://127.0.0.1:${address.port}`,
						region: 'us-east-1',
						bucket: 'test',
						accessKeyId: 'test',
						secretAccessKey: 'test',
						root: 'logs',
					},
					db,
					'link',
					signal,
				);
			await expect(run(first.signal)).rejects.toMatchObject({ name: 'AbortError' });
			expect(completed()).toBe(false);
			await run(new AbortController().signal);
			await run(new AbortController().signal);
			expect(attempts).toEqual([1, 2, 2]);
			expect(Buffer.concat(parts).equals(content)).toBe(true);
			expect(completed()).toBe(true);
			expect(condition()).toBe({ aws: '*', gcs: undefined }[provider]);
		} finally {
			server.closeAllConnections();
			server.close();
			db.close();
			rmSync(dir, { recursive: true, force: true });
		}
	},
);

function rejectingBucket(rejected: string, attempts: string[]) {
	return createServer((req, res) => {
		req.resume();
		if (req.method === 'GET') {
			res.end('<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>');
			return;
		}
		const name = new URL(req.url!, 'http://localhost').pathname.split('/').at(-1)!;
		attempts.push(name);
		if (name === rejected || req.headers['if-none-match'] !== undefined || req.headers['if-match'] !== undefined) {
			res.writeHead(400).end('<Error><Code>InvalidRequest</Code></Error>');
			return;
		}
		res.end();
	});
}

test.each(['b2', 'gcs', 'other', 'r2'] as const)(
	'%s: a rejected file does not block other logs or repeat successful transfers',
	async (provider) => {
		const dir = mkdtempSync(join(tmpdir(), 'systemcore-upload-'));
		const newer = 'WPILIB_20270315_143000_CAPH_Q12.wpilog';
		const older = 'WPILIB_20270315_141000_CAPH_Q11.wpilog';
		const attempts: string[] = [];
		const server = rejectingBucket(newer, attempts);
		const db = new DatabaseSync(':memory:');
		try {
			for (const name of [newer, older]) {
				const path = join(dir, name);
				writeFileSync(path, 'log');
				utimesSync(path, 1, 1);
			}
			server.listen(0, '127.0.0.1');
			await once(server, 'listening');
			const address = server.address();
			assert.ok(address !== null);
			assert.ok(typeof address !== 'string');
			const run = () =>
				uploadFinished(
					new Map([['USB', dir]]),
					{
						kind: 's3',
						provider,
						endpoint: `http://127.0.0.1:${address.port}`,
						region: 'us-east-1',
						bucket: 'test',
						accessKeyId: 'test',
						secretAccessKey: 'test',
						root: 'logs',
					},
					db,
					'link',
					new AbortController().signal,
				);
			await expect(run()).rejects.toThrow('Some logs are waiting for another attempt');
			await expect(run()).rejects.toThrow('Some logs are waiting for another attempt');
			expect(attempts).toEqual([newer, older, newer]);
		} finally {
			server.closeAllConnections();
			server.close();
			db.close();
			rmSync(dir, { recursive: true, force: true });
		}
	},
);

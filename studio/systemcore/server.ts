import { changes, cloudStatus } from '@/systemcore/api';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { listLogs, transfer, changeLog, type Roots } from './logs';

const mime: Record<string, string> = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript',
	'.css': 'text/css',
	'.svg': 'image/svg+xml',
	'.wasm': 'application/wasm',
	'.json': 'application/json',
	'.woff2': 'font/woff2',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.webp': 'image/webp',
	'.glb': 'model/gltf-binary',
	'.mp4': 'video/mp4',
	'.ico': 'image/x-icon',
};

export function sameOrigin(req: IncomingMessage) {
	const { origin, host } = req.headers;
	return (
		host !== undefined &&
		(origin === undefined || origin === `http://${host}`) &&
		[undefined, 'same-origin', 'none'].includes(req.headers['sec-fetch-site']?.toString())
	);
}

export function createStudioServer(web: string, roots: Roots, paused: () => number, statusPath?: string) {
	const root = resolve(web);
	return createServer((req, res) => {
		res.setHeader('X-Content-Type-Options', 'nosniff');
		res.setHeader('X-Frame-Options', 'SAMEORIGIN');
		res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
		res.setHeader('Cache-Control', 'no-store');
		function fail(code: number) {
			if (res.headersSent) {
				res.destroy();
				return;
			}
			res.writeHead(code).end();
		}
		try {
			const url = new URL(req.url ?? '/', 'http://localhost');
			const path = decodeURIComponent(url.pathname);
			if (path.startsWith('/api/')) {
				if (!sameOrigin(req)) {
					fail(403);
					return;
				}
				if (path === '/api/cloud' && req.method === 'GET' && statusPath !== undefined) {
					const status = cloudStatus.parse(JSON.parse(readFileSync(statusPath, 'utf8')));
					res.setHeader('Content-Type', 'application/json');
					res.end(JSON.stringify(status));
					return;
				}
				if (path === '/api/paused' && req.method === 'GET') {
					res.setHeader('Content-Type', 'application/json');
					res.end(JSON.stringify(paused() > 0));
					return;
				}
				if (path === '/api/logs' && req.method === 'GET') {
					res.setHeader('Content-Type', 'application/json');
					res.end(JSON.stringify({ ...listLogs(roots), paused: paused() > 0 }));
					return;
				}
				if (path === '/api/logs' && req.method === 'POST') {
					if (req.headers['content-type'] !== 'application/json') {
						fail(403);
						return;
					}
					let body = '';
					req.setEncoding('utf8');
					req.on('data', (chunk: string) => {
						if (body.length + chunk.length > 1024 * 1024) {
							req.destroy();
							return;
						}
						body += chunk;
					});
					req.on('end', () => {
						if (paused() > 0) {
							fail(423);
							return;
						}
						try {
							const { files, next } = changes.parse(JSON.parse(body));
							const failures: string[] = [];
							for (const { volume, name, revision } of files) {
								try {
									changeLog(roots, volume, name, revision, next);
								} catch {
									failures.push(name);
								}
							}
							res.setHeader('Content-Type', 'application/json');
							res.end(JSON.stringify(failures));
						} catch {
							fail(400);
						}
					});
					return;
				}
				if (path !== '/api/log' || req.method !== 'GET') {
					fail(404);
					return;
				}
				const volume = url.searchParams.get('volume') ?? '';
				const name = url.searchParams.get('name') ?? '';
				const revision = url.searchParams.get('revision') ?? '';
				void transfer(roots, volume, name, revision, res, paused).catch(() => fail(409));
				return;
			}
			if (req.method !== 'GET' && req.method !== 'HEAD') {
				fail(405);
				return;
			}
			const file = resolve(root, `.${path}`);
			if (!file.startsWith(root + sep) && file !== root) {
				fail(403);
				return;
			}
			const target = statSync(file, { throwIfNoEntry: false })?.isFile() === true ? file : resolve(root, 'index.html');
			if (target !== file && path !== '/' && req.headers.accept?.includes('text/html') !== true) {
				fail(404);
				return;
			}
			res.setHeader('Content-Type', mime[extname(target)] ?? 'application/octet-stream');
			if (path.startsWith('/assets/')) {
				res.setHeader('Cache-Control', 'public,max-age=31536000,immutable');
			}
			createReadStream(target)
				.on('error', () => fail(404))
				.pipe(res);
		} catch {
			fail(409);
		}
	});
}

// oxlint-disable landmines/colocated-tests -- This test lives beside the Worker it exercises; the shared config is not its owner.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, test, vi } from 'vite-plus/test';
import { createTestHarness } from 'wrangler';
import { sentryDsn, sentryTunnelPath } from '../src/lib/sentry-config.ts';
import worker from './index.ts';

function unavailable(): never {
	throw new Error('The diagnostics path must not access static assets');
}

function postEnvelope(body: string) {
	return worker.fetch(
		new Request(`https://doglog.studio${sentryTunnelPath}`, {
			method: 'POST',
			body,
			headers: {
				'content-length': String(new TextEncoder().encode(body).byteLength),
				referer: 'https://doglog.studio/?log=private',
				'cf-connecting-ip': '203.0.113.15',
				'x-forwarded-for': '192.0.2.73',
				cookie: 'session=private',
				authorization: 'Bearer private',
			},
		}),
		{ ASSETS: { fetch: unavailable, connect: unavailable } },
	);
}

afterEach(() => {
	vi.unstubAllGlobals();
});

test('the diagnostics tunnel only forwards Studio envelopes, without private request headers', async () => {
	const received: Request[] = [];
	// oxlint-disable-next-line landmines/no-test-doubles -- Intercept the ingest endpoint so no test reports leave this process.
	vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
		received.push(new Request(url, init));
		return Promise.resolve(new Response(null, { status: 429, headers: { 'retry-after': '42' } }));
	});

	const dsn = new URL(sentryDsn);
	const wrongProject = new URL('/42', dsn);
	const denied = await postEnvelope(`${JSON.stringify({ dsn: wrongProject })}\n{"type":"event"}\n{}`);
	expect(denied.status).toBe(403);
	expect(received).toHaveLength(0);

	const body = `${JSON.stringify({ dsn: sentryDsn })}\n{"type":"event"}\n{"message":"Motor temp: 90 °C"}`;
	const response = await postEnvelope(body);
	expect(response.status).toBe(429);
	expect(response.headers.get('retry-after')).toBe('42');
	expect(received).toHaveLength(1);
	const upstream = received[0]!;
	expect(new URL(upstream.url).origin).toBe(dsn.origin);
	expect(new URL(upstream.url).pathname).toBe(`/api${dsn.pathname}/envelope/`);
	for (const name of [
		'referer',
		'cf-connecting-ip',
		'x-forwarded-for',
		'x-sentry-forwarded-for',
		'cookie',
		'authorization',
	]) {
		expect(upstream.headers.has(name)).toBe(false);
	}
	await expect(upstream.text()).resolves.toBe(body);
});

test('only the embed page can be framed by other sites', async () => {
	const assets = {
		fetch: () => Promise.resolve(new Response('<html></html>', { headers: { 'content-type': 'text/html' } })),
		connect: unavailable,
	};
	const policy = async (path: string) =>
		(await worker.fetch(new Request(`https://doglog.studio${path}`), { ASSETS: assets })).headers.get(
			'Content-Security-Policy',
		);
	expect(await policy('/embed')).toBe('frame-ancestors *');
	expect(await policy('/')).toBe("frame-ancestors 'self'");
	expect(await policy('/settings')).toBe("frame-ancestors 'self'");
	expect(await policy('/embedded')).toBe("frame-ancestors 'self'");
});

test('the service worker can precache the app shell after /index.html redirects to /', async () => {
	const shell = '<html>Studio</html>';
	const assets = {
		fetch: () => Promise.resolve(new Response(shell, { headers: { 'content-type': 'text/html' } })),
		connect: unavailable,
	};
	const precache = (path: string) =>
		worker.fetch(new Request(`https://doglog.studio${path}`, { headers: { 'Sec-Fetch-Dest': 'empty' } }), {
			ASSETS: assets,
		});

	const response = await precache('/');
	expect(response.status).toBe(200);
	expect(response.headers.get('Content-Security-Policy')).toBe("frame-ancestors 'self'");
	await expect(response.text()).resolves.toBe(shell);
	expect((await precache('/assets/missing.js')).status).toBe(404);
	expect((await precache('/missing.webmanifest')).status).toBe(404);
});

test('only the home page can be indexed by search engines', async () => {
	const assets = {
		fetch: () => Promise.resolve(new Response('<html></html>', { headers: { 'content-type': 'text/html' } })),
		connect: unavailable,
	};
	const headers = async (path: string) =>
		(await worker.fetch(new Request(`https://doglog.studio${path}`), { ASSETS: assets })).headers;
	const home = await headers('/?log=private');
	expect(home.get('X-Robots-Tag')).toBeNull();
	expect(home.get('Link')).toBe('<https://doglog.studio/>; rel="canonical"');
	const others = await Promise.all(
		['/dashboards/abc', '/shared/abc', '/embed', '/sitemap.xml'].map((path) => headers(path)),
	);
	expect(others.map((other) => other.get('X-Robots-Tag'))).toEqual(['noindex', 'noindex', 'noindex', 'noindex']);
});

test('preview players can probe the video and resume from a byte offset', async () => {
	const assets = {
		fetch: () =>
			Promise.resolve(new Response('abcdef', { headers: { 'Content-Type': 'video/mp4', 'Content-Length': '6' } })),
		connect: unavailable,
	};
	const read = (range: string) =>
		worker.fetch(new Request('https://doglog.studio/og.mp4', { headers: { Range: range } }), { ASSETS: assets });

	const probe = await read('bytes=0-1');
	expect(probe.status).toBe(206);
	expect(probe.headers.get('Content-Range')).toBe('bytes 0-1/6');
	expect(probe.headers.get('Content-Type')).toBe('video/mp4');
	await expect(probe.text()).resolves.toBe('ab');
	await expect((await read('bytes=2-')).text()).resolves.toBe('cdef');
	await expect((await read('bytes=-2')).text()).resolves.toBe('ef');

	const pastEnd = await read('bytes=6-');
	expect(pastEnd.status).toBe(416);
	expect(pastEnd.headers.get('Content-Range')).toBe('bytes */6');
});

const messagesAgent =
	'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0';

describe('link previews', () => {
	let server: ReturnType<typeof createTestHarness>;
	const readHome = (agent: string) => server.fetch('/', { headers: { 'User-Agent': agent } });

	beforeAll(async () => {
		const assets = await mkdtemp(join(tmpdir(), 'studio-link-preview-'));
		await writeFile(join(assets, 'index.html'), await readFile(new URL('../index.html', import.meta.url)));
		server = createTestHarness({
			workers: [
				{
					config: {
						main: 'worker/index.ts',
						compatibility_date: '2026-11-15',
						assets: { directory: assets, binding: 'ASSETS', run_worker_first: true },
					},
				},
			],
		});
		await server.listen();
		return async () => {
			await server.close();
			await rm(assets, { recursive: true, force: true });
		};
	});

	test('alternating crawler requests receive the correct home page preview', async () => {
		const discord = await readHome('Discordbot/2.0');
		const apple = await readHome(messagesAgent);
		const slack = await readHome('Slackbot-LinkExpanding 1.0');
		for (const response of [discord, apple, slack]) {
			expect(response.status).toBe(200);
			expect(response.headers.get('Vary')).toContain('User-Agent');
			expect(response.headers.get('Cache-Control')).toContain('private');
		}
		await expect(discord.text()).resolves.not.toContain('og:video');
		await expect(apple.text()).resolves.toContain('property="og:video" content="https://doglog.studio/og.mp4"');
		await expect(slack.text()).resolves.not.toContain('og:video');
	});

	test.each(['Applebot', 'Twitterbot/1.0', 'facebookexternalhit/1.1 Facebot', 'Mozilla/5.0'])(
		'%s receives only the still image',
		async (agent) => {
			const response = await server.fetch('/', { headers: { 'User-Agent': agent } });
			const body = await response.text();
			expect(body).toContain('property="og:image" content="https://doglog.studio/og.png"');
			expect(body).not.toContain('og:video');
		},
	);

	test.each([
		['/cloud', 'https://doglog.studio/og.png'],
		['/cloud?invite=invalid', 'https://doglog.studio/og.png'],
		[
			`/cloud?invite=${'a'.repeat(41)}_-&other=private#secret=private`,
			`https://cloud.doglog.dev/invite-links/preview.png?invite=${'a'.repeat(41)}_-`,
		],
		['/settings', 'https://doglog.studio/og.png'],
		['/shared/0123456789abcdef', 'https://cloud.doglog.dev/dashboard-links/0123456789abcdef/preview.png'],
		['/logs/file.wpilog', 'https://cloud.doglog.dev/log-links/preview.png?path=file.wpilog'],
		['/runs/01234567890123456789/Q18', 'https://cloud.doglog.dev/log-links/preview.png?run=Q18'],
	])('keeps a still image on %s even in Messages', async (path, image) => {
		const response = await server.fetch(path, { headers: { 'User-Agent': messagesAgent } });
		const body = await response.text();
		expect(body).toContain(`property="og:image" content="${image}"`);
		expect(body).not.toContain('og:video');
	});
});

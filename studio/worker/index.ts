// Missing assets return 404 while client-side routes serve `index.html`. Shared links get their own preview images.
import { handleTunnelRequest } from '@sentry/core';
import { sentryDsn, sentryTunnelPath } from '../src/lib/sentry-config.ts';
import { dashboardIdPattern } from '../src/link-previews/dashboard-link-preview.ts';
import { inviteTokenPattern } from '../src/link-previews/invite-link-preview.ts';
import { logLinkTarget, runLinkTarget } from '../src/link-previews/log-link-preview.ts';

// Observed on a LinkPresentation metadata request. Individual crawler tokens also occur on unrelated clients.
const videoPreviewAgent =
	'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0';
const videoTags = `<meta property="og:video" content="https://doglog.studio/og.mp4" />
<meta property="og:video:secure_url" content="https://doglog.studio/og.mp4" />
<meta property="og:video:type" content="video/mp4" />
<meta property="og:video:width" content="1200" />
<meta property="og:video:height" content="630" />`;

const linkPrefix = '/shared/';
const maxEnvelopeBytes = 2 * 1024 * 1024;

/** Only the embed page can be framed by other sites, see the embedding spec */
function withFramePolicy(response: Response, url: URL): Response {
	const framed = new Response(response.body, response);
	const embed = url.pathname.replace(/\/$/u, '') === '/embed';
	framed.headers.set('Content-Security-Policy', `frame-ancestors ${embed ? '*' : "'self'"}`);
	return framed;
}

/** The preview image for a team invite, dashboard, run, or file in storage */
function previewImageUrl({ pathname, searchParams }: URL): string | undefined {
	if (pathname === '/cloud' || pathname === '/cloud/') {
		// react-doctor-disable-next-line react-doctor/url-prefilled-privileged-action -- The image endpoint only reads the team name. Joining requires a separate signed-in action.
		const invite = searchParams.get('invite') ?? '';
		return inviteTokenPattern.test(invite)
			? `https://cloud.doglog.dev/invite-links/preview.png?invite=${invite}`
			: undefined;
	}
	if (pathname.startsWith(linkPrefix)) {
		const dashboardId = pathname.slice(linkPrefix.length).replace(/\/$/u, '');
		return dashboardIdPattern.test(dashboardId)
			? `https://cloud.doglog.dev/dashboard-links/${dashboardId}/preview.png`
			: undefined;
	}
	const run = runLinkTarget(pathname);
	if (run) {
		return `https://cloud.doglog.dev/log-links/preview.png?${new URLSearchParams({ run: run.label })}`;
	}
	const path = logLinkTarget(pathname);
	return path === undefined
		? undefined
		: `https://cloud.doglog.dev/log-links/preview.png?${new URLSearchParams({ path })}`;
}

// Static assets ignore Range, but media players probe the preview with bytes=0-1 before playing it.
async function previewVideo(request: Request, asset: Response): Promise<Response> {
	if (asset.status !== 200) {
		return asset;
	}
	const headers = new Headers(asset.headers);
	headers.set('Accept-Ranges', 'bytes');
	const [, first = '', last = ''] = request.headers.get('Range')?.match(/^bytes=(\d*)-(\d*)$/iu) ?? [];
	const ifRange = request.headers.get('If-Range');
	if (
		request.method === 'HEAD' ||
		(first === '' && last === '') ||
		(ifRange !== null && ifRange !== headers.get('ETag'))
	) {
		return new Response(asset.body, { headers });
	}

	// Only this small bundled clip is buffered.
	const video = await asset.arrayBuffer();
	const size = video.byteLength;
	const start = first === '' ? Math.max(0, size - Number(last)) : Number(first);
	const end = first !== '' && last !== '' ? Math.min(Number(last), size - 1) : size - 1;
	headers.delete('Content-Length');
	if (start > end) {
		headers.set('Content-Range', `bytes */${size}`);
		return new Response(null, { status: 416, headers });
	}
	headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
	return new Response(video.slice(start, end + 1), { status: 206, headers });
}

function isMissingAsset(request: Request, url: URL): boolean {
	if (url.pathname.startsWith('/assets/')) {
		return true;
	}
	const dest = request.headers.get('Sec-Fetch-Dest');
	return dest !== null && dest !== 'document' && dest !== 'iframe';
}

export default {
	async fetch(request: Request, env) {
		const url = new URL(request.url);
		if (url.pathname === sentryTunnelPath) {
			if (request.method !== 'POST') {
				return new Response(null, { status: 405, headers: { Allow: 'POST' } });
			}
			const contentLength = request.headers.get('content-length');
			if (contentLength === null) {
				return new Response(null, { status: 411 });
			}
			if (Number(contentLength) > maxEnvelopeBytes) {
				return new Response(null, { status: 413 });
			}
			// The SDK forwards referrer and visitor IP headers if present. Pass only what it needs to read the envelope.
			return handleTunnelRequest(new Request(request, { headers: { 'content-length': contentLength } }), {
				allowedDsns: [sentryDsn],
			});
		}
		if (request.method !== 'GET' && request.method !== 'HEAD') {
			return new Response(null, { status: 405 });
		}
		if (url.pathname === '/og.mp4') {
			return previewVideo(request, await env.ASSETS.fetch(request));
		}
		// The service worker's precache fetch for /index.html redirects to / without a navigation destination.
		if (url.pathname !== '/' && isMissingAsset(request, url)) {
			return new Response(null, { status: 404 });
		}

		// The app's `index.html`, which routes the path on the client, or the embed page's own build
		const embed = url.pathname.replace(/\/$/u, '') === '/embed';
		const page = withFramePolicy(
			await env.ASSETS.fetch(new Request(new URL(embed ? '/embed/' : '/', url), { method: request.method })),
			url,
		);
		// Only the home page belongs in search results, every other path shows someone's own dashboards, logs, or links
		if (url.pathname === '/') {
			page.headers.set('Cache-Control', 'private, no-cache');
			page.headers.append('Vary', 'User-Agent');
			page.headers.append('Link', '<https://doglog.studio/>; rel="canonical"');
		} else {
			page.headers.set('X-Robots-Tag', 'noindex');
		}
		const image = previewImageUrl(url);
		const video = url.pathname === '/' && request.headers.get('User-Agent') === videoPreviewAgent;
		if (!video && image === undefined) {
			return page;
		}

		// The static asset's validators describe the unmodified HTML.
		page.headers.set('Cache-Control', 'private, no-store');
		page.headers.delete('ETag');
		page.headers.delete('Last-Modified');
		return new HTMLRewriter()
			.on('meta[property="og:image"]', {
				element(element) {
					if (image === undefined) {
						element.after(videoTags, { html: true });
					} else {
						element.setAttribute('content', image);
					}
				},
			})
			.transform(page);
	},
} satisfies ExportedHandler<{ ASSETS: Fetcher }>;

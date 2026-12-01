// Missing assets return 404 while client-side routes serve `index.html`. Shared links get team-only preview images.
import { handleTunnelRequest } from '@sentry/core';
import { sentryDsn, sentryTunnelPath } from '../src/lib/sentry-config.ts';
import { dashboardIdPattern } from '../src/link-previews/dashboard-link-preview.ts';

const linkPrefix = '/shared/';
const maxEnvelopeBytes = 2 * 1024 * 1024;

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
		if (isMissingAsset(request, url)) {
			return new Response(null, { status: 404 });
		}

		// The app's `index.html`, which routes the path on the client
		const page = await env.ASSETS.fetch(new Request(new URL('/', url), { method: request.method }));
		if (!url.pathname.startsWith(linkPrefix)) {
			return page;
		}
		const dashboardId = url.pathname.slice(linkPrefix.length).replace(/\/$/u, '');
		if (!dashboardIdPattern.test(dashboardId)) {
			return page;
		}

		return new HTMLRewriter()
			.on('meta[property="og:image"]', {
				element(element) {
					element.setAttribute('content', `https://cloud.doglog.dev/dashboard-links/${dashboardId}/preview.png`);
				},
			})
			.transform(page);
	},
} satisfies ExportedHandler<{ ASSETS: Fetcher }>;

import { clientsClaim, setCacheNameDetails } from '@vite-pwa/workbox-swkit/core';
import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute } from '@vite-pwa/workbox-swkit/precaching';
import { registerRoute } from '@vite-pwa/workbox-swkit/routing';

setCacheNameDetails({ prefix: 'doglog-docs' });
self.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();

const manifest = self.__WB_MANIFEST;
const pages = new Set(
	manifest.filter(({ url }) => url.endsWith('/index.html')).map(({ url }) => '/' + url.slice(0, -'/index.html'.length)),
);

// Match documents before the precache, including Astro's client-side page fetches.
registerRoute(
	({ request, sameOrigin, url }) =>
		sameOrigin && (request.mode === 'navigate' || url.pathname === '/' || pages.has(url.pathname)),
	async ({ request, url }) => {
		try {
			return await fetch(request);
		} catch {
			return (await matchPrecache(url.pathname)) ?? matchPrecache('/404');
		}
	},
);

precacheAndRoute(manifest);

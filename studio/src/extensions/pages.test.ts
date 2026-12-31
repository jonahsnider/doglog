import { createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { setAgentRouter } from '@/agent/dashboard-handlers';
import { toastManager } from '@/components/toast';
import { isExportingVideo } from '@/desktop/video-export';
import type { ExtensionManifest } from './manifest';
import { navigateWithin, notify, openPage } from './open-page';
import { fromRouterLink, toRouterLink } from './page-links';
import { extensionPages, pageHref, pageLocation } from './pages';

vi.mock('@/desktop/video-export', { spy: true });

const manifest: ExtensionManifest = {
	id: 'team581.scouting',
	name: 'Scouting',
	version: '1.0.0',
	studioVersion: '2026.7.0',
	widgets: [{ id: 'app', name: 'App', entry: 'app.html' }],
	pages: [
		{ id: 'teams', name: 'Teams', widget: 'app' },
		{ id: 'teams-map', name: 'Map', widget: 'app' },
	],
};
const base = '/extensions/team581.scouting/teams';

function startRouter(url: string) {
	const rootRoute = createRootRoute();
	const router = createRouter({
		routeTree: rootRoute.addChildren([
			createRoute({ getParentRoute: () => rootRoute, path: '/' }),
			createRoute({ getParentRoute: () => rootRoute, path: '/logs' }),
			createRoute({ getParentRoute: () => rootRoute, path: '/extensions/$extensionId/$pageId/$' }),
		]),
		history: createMemoryHistory({ initialEntries: [url] }),
	});
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Has the routes these pages use
	setAgentRouter(router as unknown as Parameters<typeof setAgentRouter>[0]);
	return router;
}

let router: ReturnType<typeof startRouter>;
beforeEach(async () => {
	router = startRouter('/');
	await router.load();
});
afterEach(() => {
	vi.restoreAllMocks();
});

test('page links keep encoded paths and queries, and extensions get them back unchanged', async () => {
	const query = {
		id: '12345678901234567890',
		version: '1.0',
		flag: 'true',
		note: 'a&b=c d',
		quoted: '"a"',
		quotedNumber: '"2027"',
		quotedTwice: String.raw`"\"a\""`,
		json: '{"a":"1"}',
		empty: '""',
	};
	for (const path of ['/', '/teams/254', '/files/a%2Fb']) {
		const href = pageHref(manifest, { page: 'teams', path, query });
		// The router rewrites the URL Studio starts with
		const started = startRouter(href);
		// oxlint-disable-next-line eslint/no-await-in-loop -- Only one router is used at a time
		await started.load();
		expect(started.state.matches.at(-1)?.routeId).toBe('/extensions/$extensionId/$pageId/$');
		const location = pageLocation(base, started.state.location.publicHref);
		expect(location?.query).toEqual(query);
		expect(location?.path).toBe(path);
		// The address has the values as they are, and opens the same location
		const address = fromRouterLink(started.state.location.publicHref);
		expect(Object.fromEntries(new URL(address, 'https://doglog.studio').searchParams)).toEqual(query);
		expect(toRouterLink(address)).toBe(href);
	}
});

test('links to other pages are left to the router', async () => {
	for (const [link, folder] of [
		['/logs?folder=%221.0%22', '1.0'],
		['/logs?folder=%222027%22', '2027'],
		['/logs?folder=1.0', 1],
	] as const) {
		expect(fromRouterLink(link)).toBe(link);
		const started = startRouter(toRouterLink(link));
		// oxlint-disable-next-line eslint/no-await-in-loop -- Only one router is used at a time
		await started.load();
		expect(started.state.location.search).toEqual({ folder });
	}
});

test('a path that looks like a route pattern is kept as text', async () => {
	const link = toRouterLink(`${base}/$id?price=$5`);
	expect(link).toBe(`${base}/%24id?price=%245`);
	const started = startRouter(link);
	await started.load();
	expect(pageLocation(base, started.state.location.publicHref)).toEqual({ path: '/%24id', query: { price: '$5' } });
	expect(pageHref(manifest, { page: 'teams', path: '/$id' })).toBe(`${base}/%24id`);
});

test('extensions can only link within their own pages', () => {
	for (const path of [
		'teams',
		'/../teams-map',
		'/%2e%2e/%2E%2E/other',
		'/a?b=c',
		'/a#b',
		'/..\\..\\x',
		'/10%',
		'/bad%C0',
	]) {
		expect(() => pageHref(manifest, { page: 'teams', path })).toThrow('Invalid page path');
	}
	expect(() => pageHref(manifest, { page: 'settings' })).toThrow('no page');
	expect(pageLocation(base, `${base}-map`)).toBeUndefined();
});

test('navigation adds to the history once per location and stops once the user leaves the page', async () => {
	const go = vi.spyOn(router.history, 'push');
	openPage(manifest, { page: 'teams' });
	openPage(manifest, { page: 'teams' });
	navigateWithin(manifest, 'teams', { path: '/254', query: { tab: 'notes' } });
	expect(go.mock.calls).toEqual([[base], [`${base}/254?tab=notes`]]);
	navigateWithin(manifest, 'teams', { path: '/581', replace: true });
	expect(router.history.location.pathname).toBe(`${base}/581`);
	router.history.back();
	await vi.waitFor(() => expect(router.history.location.pathname).toBe(base));

	// A page ID that starts with another's isn't inside it
	openPage(manifest, { page: 'teams-map' });
	navigateWithin(manifest, 'teams', { path: '/late' });
	expect(router.history.location.pathname).toBe(`${base}-map`);
});

test('a notification from before a video export cannot leave it', () => {
	const add = vi.spyOn(toastManager, 'add');
	notify(manifest, 'Ready', { label: 'Open', page: 'teams' });
	const click = add.mock.calls[0]?.[0].actionProps?.onClick;
	// oxlint-disable-next-line landmines/no-test-doubles -- Only desktop builds can export videos
	vi.mocked(isExportingVideo).mockReturnValueOnce(true);
	click?.();
	expect(router.history.location.pathname).toBe('/');
	expect(add).toHaveBeenCalledTimes(2);
	click?.();
	expect(router.history.location.pathname).toBe(base);
});

test('only active extensions have pages', () => {
	const extension = { key: 'a', source: 'local', baseUrl: '', manifest } as const;
	expect(extensionPages([{ ...extension, active: false }])).toEqual([]);
	expect(extensionPages([{ ...extension, active: true }]).map(({ href }) => href)).toEqual([base, `${base}-map`]);
});

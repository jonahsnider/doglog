import type { RegisteredRouter } from '@tanstack/react-router';
import * as z from 'zod';
import { createPersistedAtom, readStorage } from '@/lib/persisted-store';

/** Pages Studio reopens to, other pages act on a link and then move on */
const reopenedRoutes = new Set([
	'/dashboards/$dashboardId',
	'/logs/',
	'/robot-editor',
	'/settings',
	'/settings/extensions',
	'/cloud',
	'/extensions/$extensionId/$pageId/$',
]);

const lastPageStore = createPersistedAtom('last-page', z.string().startsWith('/'), '/', { perWindow: true });

/**
 * Show the last page when Studio opens to its start page, see the app-shell spec. Run before the router is created, so
 * only opening Studio restores it and later visits to the start page still go to the first dashboard.
 */
export function restoreLastPage(): void {
	if (location.pathname === '/' && location.search === '' && location.hash === '') {
		const page = lastPageStore.get();
		if (page.split(/[?#]/u)[0] === '/tuning') {
			const id = readStorage('migrated-tuning');
			if (typeof id === 'string') {
				history.replaceState(history.state, '', `/dashboards/${encodeURIComponent(id)}`);
			}
			return;
		}
		history.replaceState(history.state, '', page);
	}
}

export function trackLastPage(router: RegisteredRouter): void {
	router.subscribe('onResolved', ({ toLocation }) => {
		const routeId = router.state.matches.at(-1)?.routeId;
		if (STUDIO_SYSTEMCORE && routeId !== '/dashboards/$dashboardId') {
			return;
		}
		if (routeId === undefined || !reopenedRoutes.has(routeId)) {
			return;
		}
		// Cloud's search and hash are for an invite link, which shouldn't be followed again
		// The path stays encoded, extensions can put anything in theirs, ex. `/files/a%2Fb`
		const { pathname, search } = new URL(toLocation.publicHref, location.origin);
		lastPageStore.set(routeId === '/cloud' ? pathname : router.history.createHref(pathname + search));
	});
}

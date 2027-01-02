import { useMatchRoute } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect } from 'react';
import { useDashboards } from '@/dashboards/dashboards';
import type { DashboardContents } from '@doglog/dashboards/dashboards/doc';
import { dashboardName, hasWidgets } from '@doglog/dashboards/dashboards/label';
import { logFileExtension } from '@doglog/logs/names';
import { useExtensionPages } from '@/extensions/pages';
import { sourceName, useSource } from '@/data/source';
import { sourcesStore, visibleSources } from '@/data/source-store';

/** macOS already groups an app's windows wherever it lists them, so their titles leave out the app's name */
const appNameInTitle = !(STUDIO_DESKTOP && navigator.userAgent.includes('Mac'));
/** Websites conventionally separate the page from the site with a pipe, desktop windows with a dash */
const appNameSeparator = STUDIO_DESKTOP ? '—' : '|';
/** The website's title when there's nothing to name, which search engines show for the home page, see `index.html` */
const appTitle = STUDIO_DESKTOP ? 'DogLog Studio' : 'DogLog Studio: FRC robot log viewer';

/** An unnamed empty dashboard's suggested name says nothing, and it's what a first visit (and search engines) see */
function titledDashboardName(dashboard: DashboardContents): string | undefined {
	return dashboard.name !== undefined || hasWidgets(dashboard.layout) ? dashboardName(dashboard) : undefined;
}

function usePageTitle() {
	const matchRoute = useMatchRoute();
	const dashboards = useDashboards();
	const extensionPages = useExtensionPages();
	const extensionPage = matchRoute({ to: '/extensions/$extensionId/$pageId/$' });
	if (extensionPage !== false) {
		const id = `${extensionPage.extensionId}/${extensionPage.pageId}`;
		return extensionPages.find((item) => item.id === id)?.page.name;
	}
	const match = matchRoute({ to: '/dashboards/$dashboardId' });
	if (match !== false) {
		const dashboard = dashboards.find(({ id }) => id === match.dashboardId);
		return dashboard && titledDashboardName(dashboard);
	}
	const pages = [
		['/logs', 'Logs'],
		['/cloud', 'Cloud'],
		['/settings/extensions', 'Extensions'],
		['/settings', 'Settings'],
	] as const;
	return pages.find(([to]) => matchRoute({ to }) !== false)?.[1];
}

/**
 * Title the window after the page and source it shows, ex. `Auto tuning (match_q42 +1) | DogLog Studio`, so open tabs and
 * windows can be told apart wherever the system lists them
 */
export function useWindowTitle(): void {
	const page = usePageTitle();
	const source = useSource();
	// Other visible sources are counted after the time base's name, ex. `match_q42 +1`
	const extra = useSelector(sourcesStore, (sources) => visibleSources(sources).length - 1);

	const name =
		source === undefined
			? undefined
			: `${sourceName(source).replace(logFileExtension, '')}${extra > 0 ? ` +${extra}` : ''}`;
	const details = page !== undefined && name !== undefined ? `${page} (${name})` : (page ?? name);
	let title = appTitle;
	if (details !== undefined) {
		title = appNameInTitle ? `${details} ${appNameSeparator} DogLog Studio` : details;
	}

	useEffect(() => {
		document.title = title;
		// The desktop window's title isn't kept in sync with the document's
		if (STUDIO_DESKTOP) {
			void getCurrentWindow().setTitle(title);
		}
	}, [title]);
}

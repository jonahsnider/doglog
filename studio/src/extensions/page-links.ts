import {
	createBrowserHistory,
	createMemoryHistory,
	defaultParseSearch,
	defaultStringifySearch,
	type RouterHistory,
} from '@tanstack/react-router';

// Only resolves relative URLs, the links stay on whichever origin Studio is on
export const linkOrigin = 'https://doglog.studio';

const isPageLink = (href: string) => href.startsWith('/extensions/');

/** The query in a router's link to an extension page, where every value is text */
export function pageQuery(search: string): Record<string, string> {
	return Object.fromEntries(Object.entries(defaultParseSearch(search)).map(([key, value]) => [key, String(value)]));
}

/**
 * The router's form of a link. It reads query values as JSON and rewrites them, ex. `1.0` to `1`, so in links to extension
 * pages those are quoted to stay text. It also reads `$` in a path as a parameter, ex. `/$id`, so that's escaped.
 */
export function toRouterLink(link: string): string {
	if (!isPageLink(link)) {
		return link;
	}
	const { pathname, searchParams, hash } = new URL(link, linkOrigin);
	return pathname.replaceAll('$', '%24') + defaultStringifySearch(Object.fromEntries(searchParams)) + hash;
}

/** The link to show and share for a router's link, undoes the quoting in `toRouterLink` */
export function fromRouterLink(href: string): string {
	if (!isPageLink(href)) {
		return href;
	}
	const url = new URL(href, linkOrigin);
	url.search = new URLSearchParams(pageQuery(url.search)).toString();
	return url.pathname + url.search + url.hash;
}

/** The browser's history, with extension pages' links converted between the address bar and the router */
export function createStudioHistory(): RouterHistory {
	return createBrowserHistory({
		parseLocation: () => {
			const link = toRouterLink(location.pathname + location.search + location.hash);
			// The router doesn't export its link parser, a history in memory uses the same one
			const parsed = createMemoryHistory({ initialEntries: [link] }).location;
			// An entry the router didn't add has no state, ex. from editing the hash
			Object.assign(parsed.state, window.history.state);
			return parsed;
		},
		createHref: fromRouterLink,
	});
}

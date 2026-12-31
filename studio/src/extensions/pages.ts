import { type Atom, createAtom } from '@tanstack/store';
import * as z from 'zod';
import { createPersistedAtom } from '@/lib/persisted-store';
import { supportsExtensions } from '@/embed/mode';
import type { PageTarget } from '../../../packages/extension-sdk/src/protocol';
import { linkOrigin, pageQuery, toRouterLink } from './page-links';
import { type Extension, useExtensions } from './manager';
import type { ExtensionManifest, ExtensionPage, ExtensionWidget } from './manifest';

export type PageItem = {
	extension: Extension;
	page: ExtensionPage;
	widget: ExtensionWidget;
	/** `extensionId/pageId` */
	id: string;
	href: string;
};

/** Whether installed extensions have loaded, so a missing page is really missing. A team's can still download later. */
export const extensionsReady = createAtom(false);

/** The pages of active extensions, in an order that installing or reconnecting one of them doesn't change */
export function extensionPages(extensions: readonly Extension[]): PageItem[] {
	return extensions
		.filter((extension) => supportsExtensions && extension.active)
		.toSorted((a, b) => a.manifest.name.localeCompare(b.manifest.name) || a.manifest.id.localeCompare(b.manifest.id))
		.flatMap((extension) =>
			(extension.manifest.pages ?? []).map((page) => ({
				extension,
				page,
				widget: extension.manifest.widgets.find((widget) => widget.id === page.widget)!,
				id: `${extension.manifest.id}/${page.id}`,
				href: pagePath(extension.manifest.id, page.id),
			})),
		);
}

export function useExtensionPages(): PageItem[] {
	return extensionPages(useExtensions());
}

export function useExtensionPage(id: string | undefined): PageItem | undefined {
	return useExtensionPages().find((item) => item.id === id);
}

export function pagePath(extensionId: string, pageId: string): string {
	return `/extensions/${extensionId}/${pageId}`;
}

/** Whether `pathname` is a page or a location within it */
export function isWithinPage(pathname: string, page: string): boolean {
	return pathname === page || pathname.startsWith(`${page}/`);
}

/** Whether the router can decode the path. It has no route for one it can't, ex. `/10%`. */
function canDecode(path: string): boolean {
	try {
		decodeURIComponent(path);
		return true;
	} catch {
		return false;
	}
}

/** The router's link to a location in one of the extension's own pages. Throws if there's no such page or the path leaves it. */
export function pageHref({ id, pages }: ExtensionManifest, { page, path = '/', query = {} }: PageTarget): string {
	if (pages?.some((item) => item.id === page) !== true) {
		throw new Error(`The manifest has no page "${page}".`);
	}
	const base = pagePath(id, page);
	const url = new URL(path === '/' ? base : base + path, linkOrigin);
	if (!path.startsWith('/') || /[?#]/u.test(path) || !isWithinPage(url.pathname, base) || !canDecode(url.pathname)) {
		throw new Error(
			`Invalid page path "${path}". Start it with "/", encode each segment and pass the query separately.`,
		);
	}
	url.search = new URLSearchParams(query).toString();
	return toRouterLink(url.pathname + url.search);
}

/** Where a router's link is within a page, `undefined` if it's to somewhere else */
export function pageLocation(page: string, href: string) {
	const { pathname, search } = new URL(href, linkOrigin);
	if (!isWithinPage(pathname, page)) {
		return undefined;
	}
	const path = pathname.slice(page.length);
	return { path: path === '' ? '/' : path, query: pageQuery(search) };
}

/** IDs of the pages left out of the sidebar on this device */
export const hiddenPagesStore = createPersistedAtom('hidden-extension-pages', z.array(z.string()), [], {
	saveInitial: false,
});

export function setPageHidden(id: string, hidden: boolean): void {
	hiddenPagesStore.set((ids) => [...ids.filter((other) => other !== id), ...(hidden ? [id] : [])]);
}

type Options = Readonly<Record<string, string | undefined>>;
const optionStores = new Map<string, Atom<Options>>();

/** A page's saved widget options and state. Kept on this device, apart from any dashboard's. */
export function pageOptionsStore(id: string): Atom<Options> {
	let store = optionStores.get(id);
	if (!store) {
		store = supportsExtensions
			? createPersistedAtom<Options>(
					`extension-page:${id}`,
					z.record(z.string(), z.string().optional()),
					{},
					{ saveInitial: false },
				)
			: createAtom<Options>({});
		optionStores.set(id, store);
	}
	return store;
}

export function setPageOption(id: string, option: string, value: string | undefined): void {
	// An undefined value isn't saved
	pageOptionsStore(id).set((options) => ({ ...options, [option]: value }));
}

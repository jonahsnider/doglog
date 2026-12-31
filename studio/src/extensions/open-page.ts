import * as z from 'zod';
import { getRouter } from '@/agent/dashboard-handlers';
import { toastManager } from '@/components/toast';
import { isExportingVideo } from '@/desktop/video-export';
import type { ExtensionManifest } from './manifest';
import { isWithinPage, pageHref, pagePath } from './pages';

const locationSchema = z.strictObject({
	path: z.string().optional(),
	query: z.record(z.string(), z.string()).optional(),
});
const within = locationSchema.extend({ replace: z.boolean().optional() });
const target = locationSchema.extend({ page: z.string() });
const destination = target.extend({ replace: z.boolean().optional() });
const notification = target.extend({ label: z.string().trim().min(1) }).optional();

/** Extensions can follow links as often as they like, so repeating the current one adds nothing to the history. */
function show(href: string, replace = false): void {
	const { history } = getRouter();
	if (history.location.pathname + history.location.search === href) {
		return;
	}
	// The router would treat the path as a route pattern, ex. `/$id`
	if (replace) {
		history.replace(href);
	} else {
		history.push(href);
	}
}

/** Open one of the extension's own pages */
export function openPage(manifest: ExtensionManifest, request: unknown): void {
	const { replace, ...location } = destination.parse(request);
	const href = pageHref(manifest, location);
	if (isExportingVideo()) {
		throw new Error('Pages are unavailable during a video export.');
	}
	show(href, replace);
}

/** Move within a page. Ignored once the user has started going somewhere else. */
export function navigateWithin(manifest: ExtensionManifest, page: string, request: unknown): void {
	const { replace, ...location } = within.parse(request);
	const href = pageHref(manifest, { ...location, page });
	if (isWithinPage(getRouter().history.location.pathname, pagePath(manifest.id, page))) {
		show(href, replace);
	}
}

/** The toast can outlast the start of a video export, which going somewhere else would end */
function showFromToast(href: string): void {
	if (isExportingVideo()) {
		toastManager.add({
			type: 'warning',
			title: 'Couldn’t open page',
			description: 'Finish or cancel the video export, then try again.',
		});
		return;
	}
	show(href);
}

/** Show a toast from the extension, with an optional button that opens one of its pages */
export function notify(manifest: ExtensionManifest, message: unknown, request: unknown): void {
	const description = z.string().parse(message);
	const action = notification.parse(request);
	if (!action) {
		toastManager.add({ title: manifest.name, description });
		return;
	}
	const { label, ...location } = action;
	const href = pageHref(manifest, location);
	toastManager.add({
		title: manifest.name,
		description,
		actionProps: { children: label, onClick: () => showFromToast(href) },
	});
}

// Resolves and opens what a `ResourceRef` refers to, see the extensions spec's reference resources
import { type Pane, findPane } from '@doglog/dashboards/panes/layout';
import * as z from 'zod';
import { cloudSessionStore } from '@/cloud/session';
import { currentDashboard } from '@/commands/dashboard-commands';
import { toastManager } from '@/components/toast';
import { type Dashboard, getDashboard, subscribeDashboards } from '@/dashboards/dashboards';
import { revealPane } from '@/dashboards/operations';
import { type Entry, flushData } from '@/data/data-store';
import { chooseLog } from '@/data/open-log';
import { findEntry } from '@/data/samples';
import {
	type Source,
	revealLog,
	sourceData,
	sourceId,
	sourceName,
	subscribeSource,
	toggleHidden,
} from '@/data/source-store';
import { isExportingVideo } from '@/desktop/video-export';
import { revealEntry } from '@/entries/editing';
import { getRouter } from '@/lib/app-router';
import { seek } from '@/timeline/timeline';
import type {
	EntryResourceRef,
	PageResourceRef,
	ResourceOptions,
	ResourceRef,
	SourceResourceRef,
} from '../../../packages/extension-sdk/src/resources';
import { micros } from './bridge-data';
import { parsersReady } from './log-parsers';
import { getExtensions } from './manager';
import { openSource, ResourceNeedsUserError, signInRequired, waitFor } from './open-recording';
import { openPage } from './open-page';
import { extensionPages, type PageItem } from './pages';
import { findSource } from './source-refs';

const id = z.string().min(1);
const sourceSchema = z.discriminatedUnion('kind', [
	z.object({
		type: z.literal('source'),
		kind: z.literal('recording'),
		id,
		name: z.string().optional(),
		cloud: z.object({ run: id, file: id }).optional(),
	}),
	z.object({ type: z.literal('source'), kind: z.literal('session'), id }),
]);

/** References come from extensions, their saved data and links */
export const resourceRefSchema = z.union([
	sourceSchema,
	z.object({ type: z.literal('entry'), source: sourceSchema, name: id }),
	z.object({ type: z.literal('dashboard'), id }),
	z.object({ type: z.literal('pane'), dashboardId: id, id }),
	z.object({
		type: z.literal('page'),
		extension: id,
		page: id,
		path: z.string().optional(),
		query: z.record(z.string(), z.string()).optional(),
	}),
]) satisfies z.ZodType<ResourceRef>;

export const resourceTimeSchema = z
	.number()
	.min(0)
	.max(Number.MAX_SAFE_INTEGER / micros)
	.optional();

export type ResolvedResource =
	| { type: 'source'; source: Source }
	| { type: 'entry'; source: Source; entry: Entry }
	| { type: 'dashboard'; dashboard: Dashboard }
	| { type: 'pane'; dashboard: Dashboard; pane: Pane }
	| { type: 'page'; page: PageItem };

/** What a reference is to, `undefined` when it isn't open or on this device. Never opens or loads anything. */
export function resolveResource(ref: ResourceRef): ResolvedResource | undefined {
	switch (ref.type) {
		case 'source': {
			const source = findSource(ref);
			return source && { type: 'source', source };
		}
		case 'entry': {
			const source = findSource(ref.source);
			const data = source && sourceData(source);
			const entry = data && findEntry(data.entries, ref.name);
			return entry && { type: 'entry', source, entry };
		}
		case 'dashboard': {
			const dashboard = getDashboard(ref.id);
			return dashboard && { type: 'dashboard', dashboard };
		}
		case 'pane': {
			const dashboard = getDashboard(ref.dashboardId);
			const pane = dashboard && findPane(dashboard.layout, ref.id);
			return pane && { type: 'pane', dashboard, pane };
		}
		default: {
			const page = extensionPages(getExtensions()).find((item) => item.id === `${ref.extension}/${ref.page}`);
			return page && { type: 'page', page };
		}
	}
}

async function openDashboard(dashboardId: string): Promise<Dashboard> {
	const dashboard = getDashboard(dashboardId);
	if (dashboard) {
		return dashboard;
	}
	if (!cloudSessionStore.get()) {
		throw signInRequired();
	}
	const synced = await waitFor(() => getDashboard(dashboardId), subscribeDashboards);
	if (!synced) {
		throw new Error('This dashboard was deleted, or you don’t have access to it.');
	}
	return synced;
}

function requireNoExport(): void {
	if (isExportingVideo()) {
		throw new Error('Finish or cancel the video export first.');
	}
}

/**
 * Open a resource, without offering to choose a missing recording's file. `replace` leaves the current page for it, ex.
 * the page of the link that opened it. Aborting `signal` stays where the user went while the resource opened.
 */
export async function showResource(
	ref: ResourceRef,
	{ time, replace = false, signal }: ResourceOptions & { replace?: boolean; signal?: AbortSignal } = {},
): Promise<void> {
	requireNoExport();
	const router = getRouter();
	switch (ref.type) {
		case 'source':
		case 'entry': {
			const source = await openSource(ref.type === 'entry' ? ref.source : ref);
			flushData();
			if (ref.type === 'entry' && !resolveResource(ref)) {
				throw new Error(`${sourceName(source)} has no entry named ${ref.name}.`);
			}
			signal?.throwIfAborted();
			// An export could have started while the log loaded
			requireNoExport();
			if (source.hidden === true) {
				toggleHidden(source);
			}
			revealLog(sourceId(source));
			// The entry browser is only beside dashboards
			if (replace || (ref.type === 'entry' && !currentDashboard(router))) {
				await router.navigate({ to: '/', replace });
			}
			if (ref.type === 'entry') {
				revealEntry(ref.name);
			}
			const start = sourceData(source)?.start;
			if (time !== undefined && start !== undefined) {
				seek(start + Math.round(time * micros));
			}
			break;
		}
		case 'dashboard':
		case 'pane': {
			const dashboard = await openDashboard(ref.type === 'pane' ? ref.dashboardId : ref.id);
			if (ref.type === 'pane' && !findPane(dashboard.layout, ref.id)) {
				throw new Error('This pane was closed.');
			}
			signal?.throwIfAborted();
			requireNoExport();
			await router.navigate({ to: '/dashboards/$dashboardId', params: { dashboardId: dashboard.id }, replace });
			if (ref.type === 'pane') {
				revealPane(dashboard.id, ref.id);
			}
			break;
		}
		case 'page': {
			await parsersReady();
			signal?.throwIfAborted();
			const { page, path, query } = ref;
			openPage(findExtension(ref).manifest, { page, path, query, replace });
			break;
		}
	}
}

/** The active installation, or one that's off, since its page says how to turn it on */
export function findExtension({ extension: extensionId }: PageResourceRef) {
	const installed = getExtensions().filter(({ manifest }) => manifest.id === extensionId);
	const extension = installed.find((item) => item.active) ?? installed[0];
	if (!extension) {
		throw new Error(`The extension ${extensionId} isn’t installed.`);
	}
	return extension;
}

/** Continue to a resource in case the file the user is choosing is the recording it needs */
async function showOnceChosen(ref: SourceResourceRef | EntryResourceRef, options: ResourceOptions): Promise<void> {
	const source = ref.type === 'entry' ? ref.source : ref;
	const found = await new Promise<boolean>((resolve) => {
		const finish = (result: boolean) => {
			stop();
			clearTimeout(timer);
			resolve(result);
		};
		const stop = subscribeSource(() => {
			if (findSource(source)) {
				finish(true);
			}
		});
		// Long enough to look for the file, but not to jump back here long after the user moved on
		const timer = setTimeout(() => finish(false), 120_000);
	});
	if (found) {
		await showResource(ref, { ...options, replace: getRouter().history.location.pathname === '/resource' });
	}
}

/** Let the user choose a missing recording's file, then continue to the resource. Call this during a click. */
export function chooseRecording(ref: SourceResourceRef | EntryResourceRef, options: ResourceOptions): void {
	chooseLog();
	void showOnceChosen(ref, options).catch((error: unknown) => {
		toastManager.add({ type: 'error', title: 'Couldn’t open link', description: String(error) });
	});
}

/**
 * Show a resource, opening its log first when it's closed. Rejects when it can't, and offers to choose the file of a
 * recording that isn't where this device last read it.
 */
export async function openResource(ref: ResourceRef, options: ResourceOptions = {}): Promise<void> {
	try {
		await showResource(ref, options);
	} catch (error) {
		if (
			error instanceof ResourceNeedsUserError &&
			error.needs === 'file' &&
			(ref.type === 'source' || ref.type === 'entry')
		) {
			toastManager.add({
				type: 'error',
				title: error.message,
				description: 'Choose the file to open it.',
				actionProps: { children: 'Choose file', onClick: () => chooseRecording(ref, options) },
			});
		}
		throw error;
	}
}

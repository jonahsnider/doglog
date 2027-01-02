import { reportDiagnostic } from './diagnostics';
import type { Extension } from './manager';
import { replyStorage } from './storage';
import { getDashboardVariables, subscribeVariables } from '@/dashboards/variables';
import {
	getTimeRange,
	originalData,
	getVisibleEntries,
	subscribeData,
	subscribeVisibleEntries,
	type VisibleEntries,
} from '@/data/data-store';
import { getSources, sourceData, sourceList, subscribeSource, visibleSources } from '@/data/source-store';
import { createAnnotations } from '@/timeline/annotations';
import { subscribeHover } from '@/timeline/hover';
import { getTimeline, subscribeTimeline } from '@/timeline/timeline';
import { subscribeView } from '@/widgets/graph/view';
import type { WidgetProps } from '@/widgets/widget-type';
import type { Frame, Placement } from '../../../packages/extension-sdk/src/protocol';
import { createFieldOverlays } from './field-overlays';
import { handleCommand } from './bridge-commands';
import { describeSource } from './source-refs';
import { catalogFor, configuration, subscriptions, timeline } from './bridge-data';
import { rendererDownloadError } from './renderer/protocol';
import { appearance } from './theme-tokens';
import type { ExtensionWidget } from './manifest';

// The snapshot owns the index so closing a log releases its entries even when no bridges remain.
const catalogs = new WeakMap<
	VisibleEntries,
	{ sources: ReturnType<typeof getSources>; index: ReturnType<typeof catalogFor> }
>();

export function buildCatalog(visible: VisibleEntries) {
	const sources = getSources();
	const cached = catalogs.get(visible);
	if (cached?.sources === sources) {
		return cached.index;
	}
	const shown = visibleSources(sources);
	const result = catalogFor(
		visible,
		visible.map(({ data }, index) => {
			const match = shown.find((source) => sourceData(source) === originalData(data));
			return match ? describeSource(match) : { id: String(index), name: '', type: 'log' };
		}),
	);
	catalogs.set(visible, { sources, index: result });
	return result;
}

const noVariables = new Map<string, unknown>();
export function connectBridge(
	port: MessagePort,
	extension: Extension,
	getDashboardId: () => string | undefined,
	target?: { getProps: () => WidgetProps & { placement: Placement }; element: HTMLElement; widget: ExtensionWidget },
) {
	const extensionId = extension.manifest.id;
	const data = subscriptions();
	const renderers: { refresh: () => void; dispose: () => void }[] = [];
	let stopRobots: (() => void) | undefined;
	const annotations = createAnnotations(extension.manifest);
	const overlays = createFieldOverlays(extensionId, (click) => port.postMessage({ type: 'fieldOverlayClick', click }));
	let variables: ReadonlyMap<string, unknown> | undefined;
	let pending: number | undefined;
	let visible = !target;
	let disposed = false;
	let configChanged = true;
	let themeChanged = true;
	let previous: VisibleEntries | undefined;
	let catalog: ReturnType<typeof buildCatalog> | undefined;
	let placed: string | undefined;

	// Sent as it changes instead of with frames, which wait for the widget to be visible
	function place() {
		const placement = target?.getProps().placement;
		const next = JSON.stringify(placement);
		if (placement && next !== placed) {
			placed = next;
			port.postMessage({ type: 'placement', placement });
		}
	}
	function flush() {
		pending = undefined;
		if (disposed || !visible || (target && document.hidden)) {
			return;
		}
		const start = getTimeRange()?.start ?? 0;
		const entries = getVisibleEntries();
		const changed = previous !== entries;
		if (changed || !catalog) {
			previous = entries;
			catalog = buildCatalog(entries);
		}
		const frame: Frame = {
			type: 'frame',
			timeline: timeline(start, entries, catalog.catalog),
			values: new Map(),
			histories: new Map(),
		};
		const dashboardId = getDashboardId();
		const nextVariables = dashboardId === undefined ? noVariables : getDashboardVariables(dashboardId);
		if (variables !== nextVariables) {
			variables = nextVariables;
			frame.variables = variables;
		}
		if (changed) {
			frame.catalog = catalog.catalog;
			configChanged = true;
		}
		if (target && configChanged) {
			frame.config = configuration(target.getProps(), target.widget, catalog.catalog.sources);
			configChanged = false;
		}
		if (themeChanged) {
			frame.appearance = appearance(target?.element ?? document.documentElement);
			themeChanged = false;
		}
		data.collect(frame, catalog.entries, getTimeline().time, start);
		port.postMessage(frame);
		if (target) {
			delete target.element.dataset['capturePending'];
		}
	}
	function schedule() {
		for (const renderer of renderers) {
			renderer.refresh();
		}
		if (!disposed && visible && (!target || !document.hidden) && pending === undefined) {
			pending = target ? requestAnimationFrame(flush) : window.setTimeout(flush, 16);
		}
	}
	async function handlePageMessage(message: { type?: string; message?: unknown; action?: unknown; target?: unknown }) {
		const placement = target?.getProps().placement;
		const { navigateWithin, notify, openPage } = await import('./open-page');
		if (disposed) {
			return;
		}
		if (message.type === 'notify') {
			notify(extension.manifest, message.message, message.action);
		} else if (message.type === 'openPage') {
			openPage(extension.manifest, message.target);
		} else if (placement?.type === 'page') {
			navigateWithin(extension.manifest, placement.id, message.target);
		}
	}
	async function attachRenderer(rendererPort: MessagePort) {
		const { connectRenderer } = await import('./renderer/host');
		if (disposed) {
			rendererPort.close();
			return;
		}
		renderers.push(connectRenderer(rendererPort, extensionId, () => visible && !document.hidden));
	}
	function onMessage({
		data: message,
	}: MessageEvent<{
		type?: string;
		message?: unknown;
		action?: unknown;
		target?: unknown;
		request?: unknown;
		reply?: unknown;
		port?: unknown;
	} | null>) {
		if (message?.type === 'notify' || message?.type === 'openPage' || message?.type === 'navigate') {
			void handlePageMessage(message).catch((error: unknown) =>
				reportDiagnostic(extension.key, target?.getProps().paneId ?? 'background', 'error', String(error)),
			);
			return;
		}
		if (message?.type === 'storage') {
			void replyStorage(extensionId, message.request, message.reply);
			return;
		}
		if (message?.type === 'resource') {
			void import('./resource-links').then(({ replyResource }) =>
				disposed ? undefined : replyResource(message.request, message.reply),
			);
			return;
		}
		if (message?.type === 'robots') {
			void import('./robots').then(({ sendRobots }) => {
				if (!disposed) {
					stopRobots ??= sendRobots((robots) => port.postMessage({ type: 'robots', robots }));
				}
				return undefined;
			});
			return;
		}
		if (message?.type === 'robotModel') {
			void import('./robots').then(({ replyRobotModel }) =>
				disposed ? undefined : replyRobotModel(message.request, message.reply),
			);
			return;
		}
		if (message?.type === 'renderer') {
			const { port: rendererPort } = message;
			if (target && rendererPort instanceof MessagePort) {
				void attachRenderer(rendererPort).catch((error: unknown) => {
					rendererPort.postMessage({ error: rendererDownloadError }, []);
					rendererPort.close();
					reportDiagnostic(extension.key, target.getProps().paneId, 'error', String(error));
				});
			}
			return;
		}
		const dashboardId = getDashboardId();
		if (message?.type === 'dashboard') {
			void import('./dashboard').then(({ replyDashboard }) => {
				return disposed ? undefined : replyDashboard(message.request, message.reply, dashboardId);
			});
			return;
		}
		if (message?.type === 'commands') {
			void import('./command-requests').then(({ replyCommands }) =>
				disposed ? undefined : replyCommands(message.request, message.reply, { extensionId, dashboardId }),
			);
			return;
		}
		handleCommand(message, target?.getProps(), target?.widget, data, annotations, overlays, dashboardId);
		schedule();
	}
	const subscriptionsToRemove = [
		subscribeVariables(schedule),
		subscribeData(schedule, !target),
		subscribeVisibleEntries(schedule),
		subscribeTimeline(schedule),
		subscribeHover(schedule),
		subscribeView(schedule),
		subscribeSource(() => {
			annotations.dispose(new Set(sourceList(getSources()).map((source) => sourceData(source))));
			previous = undefined;
			schedule();
		}),
	];
	const intersection =
		target &&
		new IntersectionObserver(([entry]) => {
			visible = entry?.isIntersecting === true;
			schedule();
		});
	if (target) {
		intersection?.observe(target.element);
	}
	const theme = new MutationObserver(() => {
		themeChanged = true;
		schedule();
	});
	theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
	document.addEventListener('visibilitychange', schedule);
	port.addEventListener('message', onMessage);
	port.start();
	place();
	if (!target) {
		flush();
	}
	return {
		refresh() {
			place();
			configChanged = true;
			schedule();
		},
		dispose() {
			disposed = true;
			annotations.dispose();
			overlays.dispose();
			stopRobots?.();
			for (const renderer of renderers) {
				renderer.dispose();
			}
			if (pending !== undefined) {
				if (target) {
					cancelAnimationFrame(pending);
				} else {
					window.clearTimeout(pending);
				}
			}
			intersection?.disconnect();
			theme.disconnect();
			for (const unsubscribe of subscriptionsToRemove) {
				unsubscribe();
			}
			document.removeEventListener('visibilitychange', schedule);
			port.removeEventListener('message', onMessage);
		},
	};
}

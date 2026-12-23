import { getTimeRange, getVisibleEntries, subscribeData, type VisibleEntries } from '@/data/data-store';
import { getSources, sourceData, sourceId, subscribeSource, visibleSources } from '@/data/source-store';
import { getHoverTime, subscribeHover } from '@/timeline/hover';
import { getTimeline, subscribeTimeline } from '@/timeline/timeline';
import { getViewRange, subscribeView } from '@/widgets/graph/view';
import type { WidgetProps } from '@/widgets/widget-type';
import type { Frame } from '../../../packages/extension-sdk/src/protocol';
import { handleCommand } from './bridge-commands';
import { catalogFor, configuration, micros, subscriptions } from './bridge-data';
import type { ExtensionWidget } from './manifest';

function appearance(element: HTMLElement): Frame['appearance'] {
	const style = getComputedStyle(element);
	const colors = Object.fromEntries(
		[
			'background-body',
			'background-surface',
			'background-card',
			'text-primary',
			'text-secondary',
			'border',
			'accent',
			'warning',
			'error',
		].map((token) => {
			const name = `--color-${token}`;
			return [name, style.getPropertyValue(name)];
		}),
	);
	return { theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light', colors };
}

function timeline(start: number): Frame['timeline'] {
	const { time, playback, speed, playbackRate, live } = getTimeline();
	const hover = getHoverTime();
	const range = getTimeRange();
	const view = getViewRange();
	const seconds = (timestamp: number) => (timestamp - start) / micros;
	return {
		time: time === undefined ? undefined : seconds(time),
		hover: hover === undefined ? undefined : seconds(hover),
		range: range && { start: 0, end: seconds(range.end) },
		visibleRange: view && { start: seconds(view.start), end: seconds(view.end) },
		playback,
		speed,
		playbackRate,
		live,
	};
}

function buildCatalog(visible: VisibleEntries) {
	const shown = visibleSources(getSources());
	return catalogFor(
		visible,
		visible.map(({ data }, index) => {
			const match = shown.find((source) => sourceData(source) === data);
			return match
				? { id: sourceId(match), name: match.type === 'live' ? 'Live' : match.fileName, type: match.type }
				: { id: String(index), name: '', type: 'log' };
		}),
	);
}

export function connectBridge(
	port: MessagePort,
	getProps: () => WidgetProps,
	element: HTMLElement,
	widget: ExtensionWidget,
) {
	const data = subscriptions();
	let pending: number | undefined;
	let visible = false;
	let disposed = false;
	let configChanged = true;
	let themeChanged = true;
	let previous: VisibleEntries | undefined;
	let catalog: ReturnType<typeof buildCatalog> | undefined;

	function flush() {
		pending = undefined;
		if (disposed || !visible || document.hidden) {
			return;
		}
		const start = getTimeRange()?.start ?? 0;
		const frame: Frame = { type: 'frame', timeline: timeline(start), values: new Map(), histories: new Map() };
		const entries = getVisibleEntries();
		if (!catalog || previous !== entries) {
			previous = entries;
			catalog = buildCatalog(entries);
			frame.catalog = catalog.catalog;
			configChanged = true;
		}
		if (configChanged) {
			frame.config = configuration(getProps(), widget, catalog.catalog.sources);
			configChanged = false;
		}
		if (themeChanged) {
			frame.appearance = appearance(element);
			themeChanged = false;
		}
		data.collect(frame, catalog.entries, getTimeline().time, start);
		port.postMessage(frame);
		delete element.dataset['capturePending'];
	}
	function schedule() {
		if (!disposed && visible && !document.hidden && pending === undefined) {
			pending = requestAnimationFrame(flush);
		}
	}
	function onMessage(event: MessageEvent<unknown>) {
		handleCommand(event.data, getProps(), widget, data);
		schedule();
	}
	const subscriptionsToRemove = [
		subscribeData(schedule),
		subscribeTimeline(schedule),
		subscribeHover(schedule),
		subscribeView(schedule),
		subscribeSource(() => {
			previous = undefined;
			schedule();
		}),
	];
	const intersection = new IntersectionObserver(([entry]) => {
		visible = entry?.isIntersecting === true;
		schedule();
	});
	intersection.observe(element);
	const theme = new MutationObserver(() => {
		themeChanged = true;
		schedule();
	});
	theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
	document.addEventListener('visibilitychange', schedule);
	port.addEventListener('message', onMessage);
	port.start();
	schedule();
	return {
		refresh() {
			configChanged = true;
			schedule();
		},
		dispose() {
			disposed = true;
			if (pending !== undefined) {
				cancelAnimationFrame(pending);
			}
			intersection.disconnect();
			theme.disconnect();
			for (const unsubscribe of subscriptionsToRemove) {
				unsubscribe();
			}
			document.removeEventListener('visibilitychange', schedule);
			port.removeEventListener('message', onMessage);
		},
	};
}

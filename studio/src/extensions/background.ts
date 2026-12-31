import type { RegisteredRouter } from '@tanstack/react-router';
import { currentDashboard } from '@/commands/dashboard-commands';
import { subscribeDashboards } from '@/dashboards/dashboards';
import { getSources, subscribeSource } from '@/data/source-store';
import { getTimeline, subscribeTimeline } from '@/timeline/timeline';
import type { BackgroundSnapshot } from '../../../packages/extension-sdk/src/protocol';
import { connectBridge } from './bridge';
import { reportDiagnostic } from './diagnostics';
import { openSources, sourceTransitions, type EmitLifecycle } from './lifecycle';
import { bundle } from './log-parsers';
import { getExtensions, watchExtensions, type Extension } from './manager';
import { startBackgroundSandbox } from './parser-sandbox';

function attach(router: RegisteredRouter, extension: Extension, port: MessagePort) {
	const getDashboardId = () => currentDashboard(router)?.id;
	const bridge = connectBridge(port, extension, getDashboardId);
	let dashboardId = getDashboardId();
	let playback = getTimeline().playback;
	let open = openSources(getSources());
	const snapshot: BackgroundSnapshot = {
		sources: open.sources,
		liveConnected: open.liveConnected,
		dashboardId,
		playback,
	};
	port.postMessage({ type: 'initial', snapshot });
	const emit: EmitLifecycle = (event, payload) => port.postMessage({ type: 'lifecycle', event, payload });
	function dashboardChanged() {
		const next = getDashboardId();
		if (next !== dashboardId) {
			dashboardId = next;
			bridge.refresh();
			emit('dashboardChanged', { dashboardId });
		}
	}
	const stops = [
		router.subscribe('onResolved', dashboardChanged),
		subscribeDashboards(dashboardChanged),
		subscribeTimeline(() => {
			const next = getTimeline().playback;
			if (next !== playback) {
				playback = next;
				emit('playbackChanged', { playback });
			}
		}),
		subscribeSource(() => {
			const next = openSources(getSources());
			sourceTransitions(open, next, emit);
			open = next;
		}),
	];
	return () => {
		for (const stop of stops) {
			stop();
		}
		bridge.dispose();
	};
}

async function start(router: RegisteredRouter, extension: Extension, entrypoint: string, controller: AbortController) {
	const { signal } = controller;
	function fail(error: unknown) {
		if (!signal.aborted) {
			reportDiagnostic(extension.key, 'background', 'fatal', String(error));
			controller.abort();
		}
	}
	try {
		const bytes = await bundle(
			{ extension, parser: { entrypoint, name: extension.manifest.name } },
			AbortSignal.any([signal, AbortSignal.timeout(15000)]),
		);
		const port = await startBackgroundSandbox(bytes, signal);
		signal.throwIfAborted();
		const timeout = window.setTimeout(() => fail('The background worker took too long to start.'), 15000);
		signal.addEventListener('abort', () => window.clearTimeout(timeout), { once: true });
		let started = false;
		port.addEventListener('message', ({ data }: MessageEvent<{ type?: unknown; message?: unknown } | null>) => {
			if (data?.type === 'fatal' && typeof data.message === 'string') {
				fail(data.message);
			}
			if (data?.type === 'ready' && !started) {
				started = true;
				window.clearTimeout(timeout);
				try {
					signal.addEventListener('abort', attach(router, extension, port), { once: true });
				} catch (error) {
					fail(error);
				}
			}
		});
		port.start();
	} catch (error) {
		fail(error);
	}
}

export function startBackgrounds(router: RegisteredRouter) {
	const workers = new Map<Extension, AbortController>();
	function refresh() {
		const installed = new Set(getExtensions());
		for (const [extension, controller] of workers) {
			if (!installed.has(extension) || !extension.active) {
				controller.abort();
				workers.delete(extension);
			}
		}
		for (const extension of installed) {
			const { background } = extension.manifest;
			if (extension.active && background && !workers.has(extension)) {
				const controller = new AbortController();
				workers.set(extension, controller);
				void start(router, extension, background.entrypoint, controller);
			}
		}
	}
	const stop = watchExtensions(refresh);
	refresh();
	window.addEventListener('pagehide', (event) => {
		if (!event.persisted) {
			stop();
			for (const controller of workers.values()) {
				controller.abort();
			}
		}
	});
}

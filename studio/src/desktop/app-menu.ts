import type { RegisteredRouter } from '@tanstack/react-router';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { type AppCommand, canRunCommand, commands, runCommand } from '@/commands/app-commands';
import { nativeMenu } from '@/commands/commands';
import menuCommands from '@/commands/menu-commands.json';
import { aboutDialogOpen } from '@/components/about-dialog-handle';
import { closedStore, subscribeDashboards } from '@/dashboards/dashboards';
import { hoveredPaneIdStore } from '@/dashboards/pane-state';
import { subscribeData } from '@/data/data-store';
import { openLogPath } from '@/data/open-log';
import { clearRecentLogs, recentLogLabels, recentLogsStore } from '@/data/recent-logs';
import { subscribeSource } from '@/data/source';
import { subscribeVideoExport } from '@/desktop/video-export';
import { subscribeEditorHistory } from '@/commands/editor-history';
import { runningSimulatorStore } from '@/simulator/start-simulator';
import { isUpdateBusy, type UpdateState, updateLabel, watchUpdate } from '@/updater';
import { consoleFilterInputs } from '@/widgets/console/filter-inputs';

const menuActions: Readonly<Record<keyof typeof menuCommands, AppCommand>> = commands;

/** Connect the window to the native menu, which is already installed by the time the webview loads. */
export async function setUpAppMenu(router: RegisteredRouter): Promise<void> {
	if (!nativeMenu) {
		return;
	}

	const actions = new Map(Object.entries(menuActions).filter(([id]) => Object.hasOwn(menuCommands, id)));
	await getCurrentWebviewWindow().listen<string>('app-menu-action', ({ payload: id }) => {
		if (id === 'about') {
			aboutDialogOpen.set(true);
		} else if (id === 'clearRecent') {
			clearRecentLogs();
		} else if (id.startsWith('recent:')) {
			void openLogPath(id.slice('recent:'.length));
		} else {
			const command = actions.get(id);
			if (command && canRunCommand(router, command)) {
				runCommand(router, command);
			}
		}
	});

	let update: UpdateState | undefined;
	let lastEnabled: string[] = [];
	let lastUpdateText: string | undefined;
	let lastPaths: readonly string[] | undefined;
	let pending = Promise.resolve();
	const publish = () => {
		const paths = recentLogsStore.get();
		const updateText =
			update?.phase === 'downloaded'
				? 'Relaunch to Update'
				: update?.phase === 'available'
					? `${updateLabel(update)}…`
					: update && updateLabel(update);
		const enabled = ['about'];
		for (const [id, command] of actions) {
			if (canRunCommand(router, command) && (id !== 'update' || update === undefined || !isUpdateBusy(update))) {
				enabled.push(id);
			}
		}
		// The live data store can notify every frame. Only send changes, in order.
		if (
			paths === lastPaths &&
			updateText === lastUpdateText &&
			enabled.length === lastEnabled.length &&
			enabled.every((id, index) => id === lastEnabled[index])
		) {
			return;
		}
		lastPaths = paths;
		lastUpdateText = updateText;
		lastEnabled = enabled;
		const labels = recentLogLabels(paths);
		const recent = paths.map((path, index) => ({ path, label: labels[index]! }));
		pending = pending
			.then(() => invoke<void>('update_app_menu', { view: { enabled, updateText, recent } }))
			.catch((error: unknown) => globalThis.reportError(error));
	};
	router.subscribe('onResolved', publish);
	subscribeDashboards(publish);
	hoveredPaneIdStore.subscribe(publish);
	closedStore.subscribe(publish);
	subscribeSource(publish);
	runningSimulatorStore.subscribe(publish);
	subscribeData(publish);
	subscribeVideoExport(publish);
	consoleFilterInputs.subscribe(publish);
	subscribeEditorHistory(publish);
	recentLogsStore.subscribe(publish);
	// Undo and Redo follow whether a text field is focused.
	document.addEventListener('focusin', publish);
	document.addEventListener('focusout', () => queueMicrotask(publish));
	// Also publishes the first snapshot, once the action listener is ready.
	watchUpdate((state) => {
		update = state;
		publish();
	});
}

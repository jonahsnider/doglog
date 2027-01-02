import { hashKey } from '@tanstack/react-query';
import { getDashboard, getDoc, docs, idsStore, subscribeDashboards } from '@/dashboards/dashboards';
import { closeLockedToast } from '@/dashboards/lock-ui';
import { zoomPane } from '@/dashboards/pane-state';
import { nativeSlide } from '@/panes/native-zoom';
import { type PaneNode, panes } from '@doglog/dashboards/panes/layout';
import { type ComputedDefinition, writeComputed } from '@doglog/dashboards/dashboards/computed-doc';
import { checkComputed } from '@/computed/check';
import { getVisibleEntries, type Entry } from '@/data/data-store';
import { addSave, finishSaves, keepUnsaved } from '@/embed/native-saves';
import { closeNativeOptions, setNativeOption } from '@/panes/native-options-sheet';
import { widgetOptionsPane } from '@/panes/widget-options-handle';
import { keyboardHints, nativePaneIndex } from '@/lib/mobile-layout';

function movePanes(index: number, position = index, duration = 0) {
	if (nativePaneIndex.get() !== index) {
		widgetOptionsPane.set(undefined);
		nativePaneIndex.set(index);
	}
	const style = document.documentElement.style;
	style.setProperty('--pane-duration', `${duration}ms`);
	style.setProperty('--pane-position', String(position));
}

export function viewerControls(show: (input: { id: string }) => unknown, updateOptions: (options: unknown) => void) {
	let stopWatching: (() => void) | undefined;
	let save: (() => void) | undefined;
	let previewing = false;
	let shownDashboard: string | undefined;
	widgetOptionsPane.subscribe((pane) => {
		if (pane === undefined) {
			closeNativeOptions();
		}
	});
	return {
		movePanes,
		finishSaves,
		setKeyboardConnected(connected: boolean) {
			keyboardHints.set(connected);
		},
		openWidgetOptions(pane: string) {
			widgetOptionsPane.set(pane);
		},
		closeWidgetOptions(pane: string) {
			widgetOptionsPane.set((current) => (current === pane ? undefined : current));
		},
		/**
		 * With `preview`, the widget shows the value without saving it, ex. while a slider is dragged. Returns what's wrong
		 * with the value once the app was sent the controls with the new one.
		 */
		async setWidgetOption(pane: string, id: string, value: unknown, preview = false) {
			previewing = preview;
			const problem = setNativeOption(pane, id, value);
			if (!preview) {
				save?.();
			}
			await new Promise<void>((resolve) => {
				setTimeout(resolve);
			});
			return problem;
		},
		check(input: ComputedDefinition & { name: string }) {
			const sources = getVisibleEntries();
			for (const map of sources.length > 0 ? sources.map((source) => source.map) : [new Map<string, Entry>()]) {
				const problem = checkComputed(map, input).errors[0];
				if (problem) {
					throw new Error(problem.message);
				}
			}
		},
		async show(
			saved: PaneNode,
			locked: boolean,
			computed: (ComputedDefinition & { name: string })[],
			options: unknown,
			/** Widgets changed by one edit, ex. both of them when a binding is moved */
			saveWidgets: (changes: { pane: string; previous: string; value: string }[]) => void,
			index?: number | null,
			/** The pane filling the dashboard, only when its panes are shown together */
			zoomed?: string | null,
			/** The dashboard was unlocked in the viewer */
			unlock?: () => void,
			/** The saved dashboard's ID, since each one is shown as `viewer` */
			dashboard?: string,
		) {
			stopWatching?.();
			if (dashboard !== shownDashboard) {
				// Its Unlock button would unlock this dashboard instead
				closeLockedToast();
				shownDashboard = dashboard;
			}
			previewing = false;
			const layout = keepUnsaved(saved, getDashboard('viewer')?.layout);
			if (index === undefined || index === null) {
				if (nativePaneIndex.get() !== undefined) {
					widgetOptionsPane.set(undefined);
					nativePaneIndex.set(undefined);
				}
			} else {
				movePanes(index);
			}
			const open = widgetOptionsPane.get();
			if (open !== undefined) {
				const previous = getDashboard('viewer')?.layout;
				const type = (tree: PaneNode) => panes(tree).find((pane) => pane.id === open)?.widget?.type;
				// Native saves echo the edited widget back through show. Keep its options open for further edits.
				if (
					!previous ||
					previous.kind !== layout.kind ||
					type(layout) === undefined ||
					type(previous) !== type(layout)
				) {
					widgetOptionsPane.set(undefined);
				}
			}
			updateOptions(options);
			const id = 'viewer';
			docs.delete(id);
			const { doc } = getDoc(id, { layout, locked });
			for (const { name, ...definition } of computed) {
				writeComputed(doc, name, definition);
			}
			doc.commit();
			// Loading the panes again doesn't slide them
			nativeSlide.set(undefined);
			zoomPane(id, zoomed ?? undefined);
			idsStore.set([id]);
			const previous = new Map(panes(layout).map((pane) => [pane.id, pane.widget]));
			let wasLocked = locked;
			// Options can change while the viewer is still loading.
			save = () => {
				const current = getDashboard(id);
				if (!current) {
					return;
				}
				// Before any edits, which the app refuses to save while its dashboard is locked
				if (wasLocked && current.locked !== true) {
					unlock?.();
				}
				wasLocked = current.locked === true;
				const changes = [];
				for (const { id: key, widget: after } of panes(current.layout)) {
					const before = previous.get(key);
					if (before && after && before !== after && hashKey([after]) !== hashKey([before])) {
						previous.set(key, after);
						addSave(key, after);
						changes.push({ pane: key, previous: JSON.stringify(before), value: JSON.stringify(after) });
					}
				}
				if (changes.length > 0) {
					saveWidgets(changes);
				}
			};
			await show({ id });
			// A newer native load can replace the viewer during navigation. Only its listener should save edits.
			if (docs.get(id)?.doc !== doc) {
				return;
			}
			stopWatching = subscribeDashboards(() => {
				if (!previewing) {
					save?.();
				}
			});
		},
	};
}

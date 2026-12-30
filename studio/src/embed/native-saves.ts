// The native apps save each edit in the viewer, then show the saved dashboard in it again. When edits come faster than
// that, ex. from tapping a stepper, the dashboard they show is missing the latest ones.
import { hashKey } from '@tanstack/react-query';
import { findPane, type PaneNode, panes, setPaneWidget, type Widget } from '@doglog/dashboards/panes/layout';

/** Each pane's widgets that were sent to be saved and haven't been shown again, oldest first */
const pending = new Map<string, string[]>();

export function addSave(pane: string, widget: Widget): void {
	pending.set(pane, [...(pending.get(pane) ?? []), hashKey([widget])]);
}

/** The viewer already shows what the app saved */
export function finishSaves(): void {
	pending.clear();
}

/** Keeps the viewer's widgets that are newer than the ones in the saved layout */
export function keepUnsaved(saved: PaneNode, viewer: PaneNode | undefined): PaneNode {
	let layout = saved;
	for (const { id, widget } of panes(saved)) {
		const saves = pending.get(id) ?? [];
		const shown = saves.indexOf(hashKey([widget]));
		const newer = viewer && findPane(viewer, id)?.widget;
		if (shown === -1 || !newer || hashKey([widget]) === saves.at(-1)) {
			pending.delete(id);
		} else {
			pending.set(id, saves.slice(shown + 1));
			layout = setPaneWidget(layout, id, newer);
		}
	}
	return layout;
}

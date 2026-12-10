// Dashboards' documents as this device saves them, with this window's undo history
import { type LoroDoc, UndoManager, type Value } from 'loro-crdt';
import {
	type DashboardContents,
	getLayoutTree,
	lockOrigin,
	notesOrigin,
	setDashboardLocked,
	writeDashboardDoc,
} from '@doglog/dashboards/dashboards/doc';
import { createPersistedDoc, removeStorage, saveDoc } from '@/lib/persisted-store';
import { createPane } from '@doglog/dashboards/panes/layout';

export type DashboardDoc = {
	readonly doc: LoroDoc;
	/**
	 * Undo or redo this window's last change to the dashboard, changes made in other windows are left alone.
	 * Returns the pane that was focused before the change, or `false` if there's nothing to undo or redo.
	 */
	travel(direction: 'undo' | 'redo'): { focusedPaneId: string | undefined } | false;
	/** Whether this window has a change to undo or redo */
	canTravel(direction: 'undo' | 'redo'): boolean;
};

const historyLimit = 100;

function storageKey(id: string): string {
	return `dashboard:${id}`;
}

/**
 * Load a dashboard's document, which is saved to localStorage and follows changes made in other windows.
 * A dashboard that was never saved gets the `initial` contents, which aren't an undo step. Its undo history lasts until
 * the window closes. Each undo step saves the pane from `getFocusedPaneId()` when the change is committed.
 */
export function loadDashboardDoc(
	id: string,
	getFocusedPaneId: () => string | undefined,
	initial?: DashboardContents,
): DashboardDoc {
	const doc = createPersistedDoc(storageKey(id));
	if (getLayoutTree(doc).roots().length === 0) {
		writeDashboardDoc(doc, initial ?? { layout: createPane() });
		doc.commit();
		if (initial?.locked === true) {
			setDashboardLocked(doc, true);
		}
	}

	let poppedFocus: Value | undefined;
	const undoManager = new UndoManager(doc, {
		// Every change is its own step
		mergeInterval: 0,
		maxUndoSteps: historyLimit,
		onPush: () => ({ value: getFocusedPaneId() ?? null, cursors: [] }),
		// Undoing calls this before pushing the redo step, which saves the focus from before undoing
		onPop: (_isUndo, { value }) => {
			poppedFocus = value;
		},
	});
	// Typing in the notepad uses the text field's undo, not the dashboard's layout undo.
	undoManager.addExcludeOriginPrefix(notesOrigin);
	undoManager.addExcludeOriginPrefix(lockOrigin);

	return {
		doc,
		travel: (direction) =>
			undoManager[direction]() && { focusedPaneId: typeof poppedFocus === 'string' ? poppedFocus : undefined },
		canTravel: (direction) => (direction === 'undo' ? undoManager.canUndo() : undoManager.canRedo()),
	};
}

/** Save a document that received changes from other devices, since only local changes are saved automatically */
export function saveDashboardDoc(id: string, doc: LoroDoc): void {
	saveDoc(storageKey(id), doc);
}

export function deleteDashboardDoc(id: string): void {
	removeStorage(storageKey(id));
}

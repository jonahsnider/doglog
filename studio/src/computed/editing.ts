import { useSelector } from '@tanstack/react-store';
import { createAtom } from '@tanstack/store';
import type * as EditorModule from '@/computed/computed-editor';
import { toastManager } from '@/components/toast';
import { getComputedEntries, setComputedEntry } from '@/dashboards/computed';
import { setEntryBrowserOpen } from '@/entries/editing';

/** The computed entry being edited in the entry browser */
export type ComputedEdit = {
	/** Changes for each edit, so the editor starts over */
	readonly key: number;
	/** The saved entry's name, `undefined` for a new one */
	readonly saved: string | undefined;
	readonly name: string;
	readonly formula: string;
	readonly unit: string | undefined;
};

export type Editor = typeof EditorModule;
let editorLoad: Promise<Editor> | undefined;

/**
 * The editor's code, loaded once. The promise is marked fulfilled when it loads, so `use()` reads it without
 * suspending. Suspending, as `lazy()` does on every first render, holds back the editor for React's ~300ms reveal
 * throttle even when the code is already loaded.
 */
export function loadEditor(): Promise<Editor> {
	if (editorLoad === undefined) {
		const loading: Promise<Editor> & { status?: 'fulfilled'; value?: Editor } =
			import('@/computed/computed-editor').then(
				(module) => {
					loading.status = 'fulfilled';
					loading.value = module;
					return module;
				},
				(error: unknown) => {
					// Retried the next time it's needed
					editorLoad = undefined;
					throw error;
				},
			);
		editorLoad = loading;
	}
	return editorLoad;
}

/** Start loading the editor before it's opened, so it opens without waiting for the formula editor's code */
export function preloadEditor(): void {
	void loadEditor().catch(() => undefined);
}

/** Whether the entry browser's Computed section is expanded, it expands to show entries as they're edited */
export const computedSectionOpen = createAtom(false);

const store = createAtom<ComputedEdit | undefined>(undefined);
let key = 0;

export function useComputedEdit(): ComputedEdit | undefined {
	return useSelector(store);
}

/** Open a new computed entry in the entry browser, empty or a copy of the logged entry named `copyOf` */
export function newComputed({ copyOf, formula = '' }: { copyOf?: string; formula?: string } = {}): void {
	open({ saved: undefined, name: `${copyOf ?? ''}Copy`, formula, unit: undefined });
}

/** Edit one of the dashboard's computed entries in the entry browser */
export function editComputed(name: string, formula: string, unit: string | undefined): void {
	open({ saved: name, name, formula, unit });
}

/**
 * Shows the editor once its code loads, so it doesn't suspend. If loading fails, the editor tries again and shows the
 * error.
 */
function open(edit: Omit<ComputedEdit, 'key'>): void {
	const editKey = ++key;
	void loadEditor()
		.catch(() => undefined)
		.finally(() => {
			store.set({ key: editKey, ...edit });
			computedSectionOpen.set(true);
			setEntryBrowserOpen(true);
		});
}

export function closeComputedEditor(): void {
	store.set(undefined);
}

/** Delete one of the dashboard's computed entries, with a toast to bring it back instead of asking first */
export function deleteComputed(dashboardId: string, name: string): void {
	const definition = getComputedEntries(dashboardId).get(name);
	if (!definition) {
		return;
	}
	setComputedEntry(dashboardId, name, undefined);
	toastManager.add({
		title: `Deleted ${name}`,
		// Puts it back rather than undoing the dashboard's last change, which may since be another one
		actionProps: { children: 'Undo', onClick: () => setComputedEntry(dashboardId, name, definition) },
	});
}

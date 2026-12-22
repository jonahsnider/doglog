// The active editor owns Undo and Redo until it returns control to the dashboard.

type Direction = 'undo' | 'redo';

export const editorHistory: {
	current:
		| { readonly canTravel: (direction: Direction) => boolean; readonly travel: (direction: Direction) => void }
		| undefined;
} = { current: undefined };

const listeners = new Set<() => void>();

/** Call `listener` when the editor's history changes, or the editor opens or closes, ex. for the app menu's Undo */
export function subscribeEditorHistory(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

export function editorHistoryChanged(): void {
	for (const listener of listeners) {
		listener();
	}
}

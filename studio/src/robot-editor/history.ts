// The Robot editor's undo history while it's open, so the app's Undo and Redo commands use it, without the commands
// loading the editor

type Direction = 'undo' | 'redo';

export const editorHistory: {
	current:
		| { readonly canTravel: (direction: Direction) => boolean; readonly travel: (direction: Direction) => void }
		| undefined;
} = { current: undefined };

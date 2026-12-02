import { createAtom } from '@tanstack/store';

/** Only mounted Console filters register here; a pane showing another widget has no filter to focus. */
export const consoleFilterInputs = createAtom<ReadonlyMap<string, HTMLInputElement>>(new Map());

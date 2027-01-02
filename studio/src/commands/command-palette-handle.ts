import { createAtom } from '@tanstack/store';
import type { PaletteItem } from '@/commands/palette-items';

/** Whether the command palette is open, kept apart from it so the sidebar and menu bar can open it */
export const commandPaletteOpen = createAtom(false);

/** A page of choices the palette opens on instead of its search, ex. which project to simulate */
export type StartPage = {
	label: string;
	items: () => PaletteItem[];
	load?: ((signal: AbortSignal) => Promise<PaletteItem[]>) | undefined;
};
export const commandPaletteStartPage = createAtom<StartPage | undefined>(undefined);

export function toggleCommandPalette(): void {
	commandPaletteOpen.set((open) => !open);
}

/** Open the palette on a page of choices */
export function openCommandPaletteAt(page: StartPage): void {
	commandPaletteStartPage.set(page);
	commandPaletteOpen.set(true);
}

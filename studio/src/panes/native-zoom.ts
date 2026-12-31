import { createAtom } from '@tanstack/store';

/** Resolved for the system's text size, in CSS pixels */
type TextSize = { size: number; line: number; spacing: number };

export type SymbolImage = { src: string; width: number; height: number };

/** What the native apps' own parts of the panes look like, so they can be drawn here while the panes slide */
export type NativeLook = {
	/** Whether a pane is zoomed once they've slid, so headers offer to restore it */
	zoomed: boolean;
	notes: string;
	/** The panes the apps show now, by ID */
	panes: Record<string, { scroll: number; notes?: string }>;
	/** CSS colors */
	accent: string;
	header?: string;
	text?: string;
	card?: string;
	/** Sizes that don't follow from the system's fonts here */
	sizes?: { icon?: number; header: TextSize; label?: TextSize; notes?: TextSize; heading?: TextSize };
	/** Whether the text is too large for several columns of widgets */
	oneColumn?: boolean;
	/** The system's icons, where they can't be drawn here */
	symbols?: { options: SymbolImage; zoom: SymbolImage; restore: SymbolImage; lock: SymbolImage };
};

/**
 * Set while panes slide because the zoomed pane changed, in a split the native apps draw over. Views the apps place over
 * the page can't keep up with it, so the page draws headers, notes, and empty panes itself until then, see
 * `NativeStandIn`.
 */
export const nativeSlide = createAtom<NativeLook | undefined>(undefined);

/** How long what's drawn here stays behind the apps' own parts, which take a few frames to show again */
const lingerMs = 250;

function painted() {
	return new Promise<void>((resolve) => {
		// Frames stop while the page is hidden
		setTimeout(resolve, 100);
		requestAnimationFrame(() => {
			requestAnimationFrame(() => {
				resolve();
			});
		});
	});
}

/** Draws the native apps' parts of the panes here, and returns once the apps can hide theirs and call `syncPanes()` */
export async function prepareSlide(look: NativeLook): Promise<void> {
	nativeSlide.set(look);
	await painted();
}

/** Waits until no panes are sliding, however long the page takes to start drawing them */
async function panesInPlace(): Promise<void> {
	const panels = [...document.querySelectorAll('[data-native-panel]')];
	const animations = panels.flatMap((panel) => panel.getAnimations());
	if (animations.length > 0) {
		await Promise.allSettled(animations.map(({ finished }) => finished));
		// Another zoom or resize could have replaced them
		await panesInPlace();
	}
}

/** Applies a zoom or layout, and returns whether it did once panes are in place. They slide after `prepareSlide()`. */
export async function movePanes(apply: () => boolean): Promise<boolean> {
	const slide = nativeSlide.get();
	if (!apply()) {
		nativeSlide.set(undefined);
		return false;
	}
	if (slide) {
		// Rendered before the next task
		await new Promise((resolve) => {
			setTimeout(resolve);
		});
		await panesInPlace();
		setTimeout(() => {
			// Kept when another zoom started since
			if (nativeSlide.get() === slide) {
				nativeSlide.set(undefined);
			}
		}, lingerMs);
	}
	return true;
}

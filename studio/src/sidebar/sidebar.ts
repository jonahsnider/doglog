import { createAtom } from '@tanstack/store';
import * as z from 'zod';
import { duration } from '@/lib/motion';
import { createPersistedAtom } from '@/lib/persisted-store';

/** Whether the sidebar only shows icons */
// The app shell in `index.html` reads this key before the app loads, see `app-shell.tsx`
export const sidebarCollapsedStore = createPersistedAtom('sidebar-collapsed', z.boolean(), false, { perWindow: true });

/** Whether the collapsed sidebar is peeking out over the main area */
export const sidebarPeekingStore = createAtom(false);

/** Bumped to toggle the shown sidebar, which keeps its own state for the mobile drawer */
const toggleRequestStore = createAtom(0);

/** Toggle the sidebar like its shortcut does, without animating */
export function requestSidebarToggle(): void {
	toggleRequestStore.set((count) => count + 1);
}

export function subscribeSidebarToggle(listener: () => void): () => void {
	return toggleRequestStore.subscribe(listener).unsubscribe;
}

type SidebarAnimation = 'collapse' | 'expand' | 'peek' | 'unpeek';

/**
 * The step playing after the sidebar's toggle is clicked, see `toggleSidebarCollapsed()`, or while the collapsed sidebar
 * starts or stops peeking, see `animateSidebarPeek()`.
 */
export const sidebarAnimationStore = createAtom<SidebarAnimation | undefined>(undefined);

/** Whether `animation` is collapsing or peeking ending, which keep the sidebar's full layout */
export function isCollapsing(animation: SidebarAnimation | undefined): boolean {
	return animation === 'collapse' || animation === 'unpeek';
}

/** How long the sidebar takes to expand, like its width transition */
const resizeDuration = duration.fastMax * 1000;
let animationTimer: ReturnType<typeof setTimeout> | undefined;

/** Plays a step, which ends after `length`. AppSidebar ends an untimed step when its transitions finish. */
function playStep(step: SidebarAnimation | undefined, length?: number): void {
	clearTimeout(animationTimer);
	sidebarAnimationStore.set(step);
	if (length !== undefined) {
		animationTimer = setTimeout(() => sidebarAnimationStore.set(undefined), length);
	}
}

/** Collapses or expands the sidebar, animated when `animate` */
export function toggleSidebarCollapsed(animate: boolean): void {
	const expanding = sidebarCollapsedStore.get();
	sidebarCollapsedStore.set(!expanding);
	if (!animate) {
		playStep(undefined);
	} else if (expanding) {
		playStep('expand', resizeDuration);
	} else {
		playStep('collapse');
	}
}

/**
 * Copies the sidebar's content into the rail under it while it peeks, or refreshes only the selected part. IDs and
 * anchor names are removed so popups don't anchor to the copy.
 */
export function copyToRail(railCopy: Element, content: Element, selector?: string): void {
	if (selector === undefined) {
		railCopy.replaceChildren(content.cloneNode(true));
	} else {
		railCopy.querySelector(selector)?.replaceWith(content.querySelector(selector)!.cloneNode(true));
	}
	for (const element of railCopy.querySelectorAll('[id]')) {
		element.removeAttribute('id');
	}
	for (const element of railCopy.querySelectorAll<HTMLElement>('[style*="anchor-name"]')) {
		element.style.removeProperty('anchor-name');
	}
}

/** Plays the collapsed sidebar's step for starting to peek over the main area when `shown`, or for stopping */
export function animateSidebarPeek(shown: boolean): void {
	playStep(shown ? 'peek' : 'unpeek');
}

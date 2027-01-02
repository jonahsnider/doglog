import { createAtom } from '@tanstack/store';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getSources, subscribeSource } from '@/data/source-store';
import { onStorageChange, readStorage, writeStorage } from '@/lib/persisted-store';

// The app shell in `index.html` reads this key before the app loads, see `app-shell.tsx`
const storageKey = 'live-session';

/**
 * Whether the desktop app is restoring the live session it closed with, so the timeline keeps its place instead of
 * sliding in just after launch. Only the first window expects one, others usually open while it's using the session.
 */
export const restoringLiveStore = createAtom(
	STUDIO_DESKTOP && getCurrentWindow().label === 'main' && readStorage(storageKey) === true,
);

/** Sessions that never connected aren't restored */
function hasRestorableSession(): boolean {
	const { live } = getSources();
	return live !== undefined && live.status !== 'connecting';
}

/** Remember whether any window has a live session to restore at the next launch */
export function trackLiveSession(): void {
	let restorable = false;
	subscribeSource(() => {
		if (restorable !== hasRestorableSession()) {
			restorable = !restorable;
			writeStorage(storageKey, restorable);
		}
	});
	// Another window without a session forgot this window's
	onStorageChange(storageKey, () => {
		if (hasRestorableSession() && readStorage(storageKey) !== true) {
			writeStorage(storageKey, true);
		}
	});
}

/** Call once restoring the live session succeeded or failed */
export function finishRestoringLive(): void {
	if (restoringLiveStore.get()) {
		writeStorage(storageKey, hasRestorableSession());
		restoringLiveStore.set(false);
	}
}

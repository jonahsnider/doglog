import { useSelector } from '@tanstack/react-store';
import { createAtom } from '@tanstack/store';
import { createElement } from 'react';
import { shortcuts } from '@/commands/shortcuts';
import { toastManager, type ToastOptions } from '@/components/toast';
import { findDesktopUpdate, watchDesktopRelease, type Check } from '@/desktop/updater';
import { installedReleaseChannel, settingsStore } from '@/settings';
import { UpdateToastTitle } from '@/update-toast-title';
import { findWebUpdate } from '@/web-updater';

type Update = {
	/** The web app can't know the new version until it loads it */
	version: string | undefined;
	/** Whether the update finished downloading before it was found, ex. in an earlier desktop session */
	downloaded?: boolean;
	/** Downloads the update without applying it, throwing if downloading fails */
	download: () => Promise<void>;
	/** Applies the downloaded update and restarts Studio into it, throwing if that fails */
	restart: () => Promise<void> | void;
	/** Releases a native update that won't be installed */
	close?: () => Promise<void>;
};

export type UpdateState = { update: Update; phase: 'available' | 'downloading' | 'downloaded' | 'restarting' };

let desktopChannel = settingsStore.get().releaseChannel ?? installedReleaseChannel;
let desktopCheckId = 0;

const updateStore = createAtom<UpdateState | undefined>(undefined);

/** How much of the update has downloaded, from 0 to 100, or `undefined` when progress isn't available */
const downloadPercentStore = createAtom<number | undefined>(undefined);

/** Every update toast shares this ID, so checking or installing again replaces the one that's shown */
const updateToastId = 'update';

function showUpdateToast({ title, ...options }: Omit<ToastOptions, 'title'> & { title: string | undefined }): void {
	toastManager.update(updateToastId, {
		...options,
		title: createElement(UpdateToastTitle, { title, percent: downloadPercentStore }),
	});
}

/** Offers a desktop update, which only downloads once the user asks */
function offerUpdate(update: Update): void {
	const downloaded = update.downloaded === true;
	updateStore.set({ update, phase: downloaded ? 'downloaded' : 'available' });
	if (downloaded) {
		showUpdateReadyToast();
		return;
	}
	showUpdateToast({
		type: 'info',
		title: 'An update is available',
		actionProps: {
			children: 'Download',
			onClick: () => void checkOrInstallUpdate(),
			shortcut: shortcuts.update,
		},
		timeout: 0,
	});
}

async function findUpdate(check: Check): Promise<Update | undefined> {
	if (STUDIO_DESKTOP) {
		return findDesktopUpdate(desktopChannel, (percent) => downloadPercentStore.set(percent), check);
	}
	// HTTP pages other than localhost, ex. Studio served on a LAN IP, have no `navigator.serviceWorker`
	const registration = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
	if (!registration) {
		return undefined;
	}
	// Checking again would wait for the new version that's already downloading, without showing its progress
	if (!registration.installing) {
		await registration.update();
	}
	return findWebUpdate(registration, (percent) => downloadPercentStore.set(percent));
}

/**
 * Offers a new version of the web app that finished downloading in the background. Every deploy is a new version, so
 * this doesn't show a toast, only the button in the sidebar. An embed tells its host page instead, see `@/embed/host`.
 */
export function offerWebUpdate(update: Update): void {
	// The user may have checked for updates while it downloaded, which shows its own progress
	if (!updateStore.get()) {
		updateStore.set({ update, phase: 'downloaded' });
	}
}

/** Check for an update. Only report errors or no update if the user asked to check. */
async function checkForUpdate(check: Check): Promise<void> {
	const manual = check === 'manual';
	const request = STUDIO_DESKTOP ? ++desktopCheckId : desktopCheckId;
	if (manual) {
		showUpdateToast({ type: 'loading', title: 'Checking for updates…' });
	}
	let update: Update | undefined;
	try {
		update = await findUpdate(check);
	} catch (error) {
		if (manual && request === desktopCheckId) {
			if (updateStore.get()?.phase === 'downloaded') {
				showUpdateReadyToast();
			} else if (!updateStore.get()) {
				showUpdateToast({ type: 'error', title: "Couldn't check for updates", description: String(error) });
			}
		}
		return;
	}

	// A newer release can replace an offer until the user starts downloading it.
	const current = updateStore.get();
	if (
		request === desktopCheckId &&
		current?.phase === 'available' &&
		update &&
		update.version !== current.update.version
	) {
		void current.update.close?.().catch(() => {});
		updateStore.set(undefined);
	}
	if (request !== desktopCheckId || updateStore.get()) {
		void update?.close?.().catch(() => {});
		// The web app's update can finish downloading in the background during the check
		if (manual && request === desktopCheckId && updateStore.get()?.phase === 'downloaded') {
			showUpdateReadyToast();
		}
		return;
	}
	if (update && !STUDIO_DESKTOP) {
		// The browser is already downloading it, so there's nothing to ask first
		showUpdateToast({ type: 'loading', title: undefined });
		await downloadUpdate(update);
	} else if (update) {
		offerUpdate(update);
	} else if (manual) {
		showUpdateToast({
			type: 'info',
			title: 'DogLog Studio is up to date',
		});
	}
}

/** Check for a newer version, or take the next step with the one that was found */
export async function checkOrInstallUpdate(): Promise<void> {
	const state = updateStore.get();
	if (!state) {
		await checkForUpdate('manual');
	} else if (state.phase === 'available') {
		showUpdateToast({ type: 'loading', title: undefined });
		await downloadUpdate(state.update);
	} else if (state.phase === 'downloaded') {
		await restartIntoUpdate(state.update);
	}
}

let stopWatching: (() => void) | undefined;

function watchDesktopChannel(): void {
	stopWatching?.();
	stopWatching = watchDesktopRelease(desktopChannel, (check) => {
		const state = updateStore.get();
		if (
			!state ||
			(state.phase === 'available' && typeof check === 'object' && state.update.version !== check.version)
		) {
			void checkForUpdate(check);
		}
	});
}

if (STUDIO_DESKTOP) {
	watchDesktopChannel();
	settingsStore.subscribe(({ releaseChannel }) => {
		const channel = releaseChannel ?? installedReleaseChannel;
		if (channel === desktopChannel) {
			return;
		}
		desktopCheckId++;
		desktopChannel = channel;
		const state = updateStore.get();
		if (state === undefined || !isUpdateBusy(state)) {
			updateStore.set(undefined);
			void state?.update.close?.().catch(() => {});
			toastManager.close(updateToastId);
		}
		watchDesktopChannel();
	});
}

export function useUpdate(): UpdateState | undefined {
	return useSelector(updateStore);
}

export function useUpdateDownloadPercent(): number | undefined {
	return useSelector(downloadPercentStore);
}

/** Calls `listener` with the update now and whenever it changes */
export function watchUpdate(listener: (state: UpdateState | undefined) => void): void {
	listener(updateStore.get());
	updateStore.subscribe(listener);
}

/** Whether the update is downloading or restarting, so nothing else can be done with it */
export function isUpdateBusy({ phase }: UpdateState): boolean {
	return phase === 'downloading' || phase === 'restarting';
}

/** What pressing the update button does next */
export function updateLabel({ update, phase }: UpdateState): string {
	const labels: Record<UpdateState['phase'], string> = {
		available: update.version === undefined ? 'Update Studio' : `Update to ${update.version}`,
		downloading: 'Downloading update…',
		downloaded: STUDIO_DESKTOP ? 'Relaunch to update' : 'Reload to update',
		restarting: STUDIO_DESKTOP ? 'Relaunching…' : 'Reloading…',
	};
	return labels[phase];
}

/** Take the next step with `update`: download it, or restart into it once it's downloaded */
export async function advanceUpdate(update: Update): Promise<void> {
	const state = updateStore.get();
	if (state?.update !== update) {
		return;
	}
	if (state.phase === 'available') {
		// The sidebar shows its own progress, so don't leave the availability toast on screen.
		toastManager.close(updateToastId);
		await downloadUpdate(update);
	} else if (state.phase === 'downloaded') {
		await restartIntoUpdate(update);
	}
}

/** Download `update`, then offer to restart into it */
async function downloadUpdate(update: Update): Promise<void> {
	const channel = desktopChannel;
	if (STUDIO_DESKTOP) {
		desktopCheckId++;
	}
	updateStore.set({ update, phase: 'downloading' });
	try {
		await update.download();
	} catch (error) {
		if (STUDIO_DESKTOP && channel !== desktopChannel) {
			// Another window may have switched channels while this update was downloading.
			discardUpdate(update);
		} else {
			// The web app only offers updates that finished downloading, checking again retries this one
			updateStore.set(STUDIO_DESKTOP ? { update, phase: 'available' } : undefined);
		}
		showUpdateToast({ type: 'error', title: "Couldn't download the update", description: String(error) });
		return;
	} finally {
		downloadPercentStore.set(undefined);
	}
	if (STUDIO_DESKTOP && channel !== desktopChannel) {
		// Another window switched channels while this one was downloading, so this update is no longer wanted
		discardUpdate(update);
		toastManager.close(updateToastId);
		return;
	}
	updateStore.set({ update, phase: 'downloaded' });
	showUpdateReadyToast();
}

function showUpdateReadyToast(): void {
	showUpdateToast({
		type: 'success',
		title: 'Update ready',
		actionProps: {
			children: STUDIO_DESKTOP ? 'Relaunch' : 'Reload',
			onClick: () => void checkOrInstallUpdate(),
			shortcut: shortcuts.update,
		},
		timeout: 0,
	});
}

/** Apply the downloaded `update` and restart Studio into it */
async function restartIntoUpdate(update: Update): Promise<void> {
	updateStore.set({ update, phase: 'restarting' });
	showUpdateToast({ type: 'loading', title: STUDIO_DESKTOP ? 'Relaunching…' : 'Reloading…' });
	try {
		await update.restart();
	} catch (error) {
		// The download is kept, so restarting can be tried again
		updateStore.set({ update, phase: 'downloaded' });
		showUpdateToast({ type: 'error', title: "Couldn't update Studio", description: String(error) });
	}
}

function discardUpdate(update: Update): void {
	updateStore.set(undefined);
	void update.close?.().catch(() => {});
	watchDesktopChannel();
}

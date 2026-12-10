import { embedded } from '@/embed/mode';
import { useSelector } from '@tanstack/react-store';
import { createAtom } from '@tanstack/store';
import { createElement } from 'react';
import { shortcuts } from '@/commands/shortcuts';
import { toastManager, type ToastOptions } from '@/components/toast';
import { findDesktopUpdate } from '@/desktop/updater';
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

function offerUpdate(update: Update | undefined): void {
	if (!update || updateStore.get()) {
		return;
	}
	const downloaded = update.downloaded === true;
	updateStore.set({ update, phase: downloaded ? 'downloaded' : 'available' });
	// An embed tells its host page instead, see `@/embed/host`
	if (embedded) {
		return;
	}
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

async function findUpdate(): Promise<Update | undefined> {
	if (STUDIO_DESKTOP) {
		return findDesktopUpdate(desktopChannel, (percent) => downloadPercentStore.set(percent));
	}
	// HTTP pages other than localhost, ex. Studio served on a LAN IP, have no `navigator.serviceWorker`
	const registration = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
	if (!registration) {
		return undefined;
	}
	await registration.update();
	return findWebUpdate(registration, (percent) => downloadPercentStore.set(percent));
}

/** Registers the web app's service worker, which also checks for a newer version */
export async function registerServiceWorker(): Promise<void> {
	// Open tabs would fail to load chunks the new version removed, so they all reload into it. The first service
	// worker never takes over open tabs, so this only happens when updating.
	navigator.serviceWorker.addEventListener('controllerchange', () => location.reload());

	let registration: ServiceWorkerRegistration | undefined;
	try {
		registration = await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
	} catch {
		// Usually means there's no internet, ex. at an event, so there's nothing worth telling the user
		return;
	}
	// Some web archivers and extensions stub `register()` to resolve to `undefined`
	if (registration === undefined) {
		return;
	}
	const showUpdate = (): void =>
		offerUpdate(findWebUpdate(registration, (percent) => downloadPercentStore.set(percent)));
	// The browser checks for a new version after loading the page, usually after registering finishes, then downloads it
	registration.addEventListener('updatefound', showUpdate);
	// Or it found one before, ex. in a tab that's still open
	showUpdate();
}

/** Check for an update. Only report errors or no update if the user asked to check. */
async function checkForUpdate(manual: boolean): Promise<void> {
	const request = STUDIO_DESKTOP ? ++desktopCheckId : desktopCheckId;
	if (manual) {
		showUpdateToast({ type: 'loading', title: 'Checking for updates…' });
	}
	let update: Update | undefined;
	try {
		update = await findUpdate();
	} catch (error) {
		if (manual && request === desktopCheckId && !updateStore.get()) {
			showUpdateToast({ type: 'error', title: "Couldn't check for updates", description: String(error) });
		}
		return;
	}

	// A check started on another channel must not put its installer back in the sidebar after switching.
	if (request !== desktopCheckId || updateStore.get()) {
		void update?.close?.().catch(() => {});
		return;
	}
	if (update) {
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
		await checkForUpdate(true);
	} else if (state.phase === 'available') {
		showUpdateToast({ type: 'loading', title: undefined });
		await downloadUpdate(state.update);
	} else if (state.phase === 'downloaded') {
		await restartIntoUpdate(state.update);
	}
}

if (STUDIO_DESKTOP) {
	settingsStore.subscribe(({ releaseChannel }) => {
		const channel = releaseChannel ?? installedReleaseChannel;
		if (channel === desktopChannel) {
			return;
		}
		desktopChannel = channel;
		const state = updateStore.get();
		if (state === undefined || !isUpdateBusy(state)) {
			updateStore.set(undefined);
			void state?.update.close?.().catch(() => {});
			toastManager.close(updateToastId);
			void checkForUpdate(false);
		}
	});
	// Development builds would always find a "newer" release. The web app checks via its service worker.
	if (!import.meta.env.DEV) {
		void checkForUpdate(false);
	}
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
			updateStore.set({ update, phase: 'available' });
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
	void checkForUpdate(false);
}

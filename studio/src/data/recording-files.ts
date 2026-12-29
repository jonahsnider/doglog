export const folderName = 'live-recordings';
// Held while choosing a recording to restore, so two windows don't choose the same one
export const claimLock = 'doglog-studio:live-recordings';

/** Held by the tab or window using a recording until it closes */
export function recordingLock(id: string): string {
	return `doglog-studio:live-recording-${id}`;
}

export function fileName(id: string): string {
	return `${id}.wpilog`;
}

export async function getFolder(): Promise<FileSystemDirectoryHandle> {
	return (await navigator.storage.getDirectory()).getDirectoryHandle(folderName, { create: true });
}

/** Hold a Web Lock until the returned function is called, `undefined` if another tab or window holds it */
export function holdLock(name: string): Promise<(() => void) | undefined> {
	return new Promise((resolve) => {
		void navigator.locks.request(name, { ifAvailable: true }, (lock) => {
			if (lock === null) {
				resolve(undefined);
				return undefined;
			}
			// Held until it resolves
			return new Promise<void>((_resolve) => {
				resolve(_resolve);
			});
		});
	});
}

export async function deleteRecordingFile(id: string): Promise<void> {
	const folder = await getFolder();
	try {
		await folder.removeEntry(fileName(id));
	} catch (error) {
		if (!(error instanceof DOMException && error.name === 'NotFoundError')) {
			throw error;
		}
	}
}

// A simulator set aside in a window stays locked until that window closes or resumes it.
function pausedKey(id: string): string {
	return `doglog-studio:paused-simulator-${id}`;
}

export function markPaused(id: string, paused: boolean): void {
	try {
		if (paused) {
			localStorage.setItem(pausedKey(id), '1');
		} else {
			localStorage.removeItem(pausedKey(id));
		}
	} catch {
		// If storage is disabled or full, keep the recording eligible for recovery.
	}
}

export function isPaused(id: string): boolean {
	try {
		return localStorage.getItem(pausedKey(id)) === '1';
	} catch {
		return false;
	}
}

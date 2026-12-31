import { detectPlatform } from '@tanstack/react-hotkeys';
import { invoke } from '@tauri-apps/api/core';
import { save } from '@tauri-apps/plugin-dialog';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { shortcuts } from '@/commands/shortcuts';
import { toastManager } from '@/components/toast';
import { getLiveRecording } from '@/data/recording';
import { downloadFile } from '@/lib/download-file';

/** Exports like saving in other apps, on the web too since saving the page isn't useful */
export const exportLiveShortcut = shortcuts.exportLive;

/** Whether the live session has data to export, it has none until it first connects */
export function canExportLive(): boolean {
	return getLiveRecording()?.started === true;
}

/** The live session's recording, and a file name for it from when the session started like WPILib's */
export async function readLiveRecording(compressed = false): Promise<{ file: Blob; name: string }> {
	const recording = getLiveRecording();
	if (recording?.startedAt === undefined) {
		throw new Error("There's no live data to export.");
	}
	// In UTC, which Studio reads WPILib's names as
	const [day, time] = new Date(recording.startedAt / 1000)
		.toISOString()
		.slice(0, 19)
		.replaceAll('-', '')
		.replaceAll(':', '')
		.split('T');
	const file = await recording.read();
	const name = `WPILIB_${day}_${time}.wpilog`;
	return compressed ? { file: await compress(file), name: `${name}.zst` } : { file, name };
}

function compress(file: Blob): Promise<Blob> {
	const worker = new Worker(new URL('./compress-recording-worker.ts', import.meta.url), { type: 'module' });
	return new Promise<Blob>((resolve, reject) => {
		worker.addEventListener('message', ({ data }: MessageEvent<Blob | string>) => {
			if (typeof data === 'string') {
				reject(new Error(data));
			} else {
				resolve(data);
			}
		});
		worker.addEventListener('error', (event) => reject(new Error(event.message)));
		worker.postMessage(file, []);
	}).finally(() => worker.terminate());
}

/** A header's value, which only takes ASCII */
const encode = (text: string) => btoa(String.fromCodePoint(...new TextEncoder().encode(text)));

/**
 * Write `file` to `path`, or a new file named after `name` in the temporary folder, for agents. Desktop only. Returns
 * where it was saved.
 */
export async function saveAgentFile(file: Blob, path: string | undefined, name?: string): Promise<string> {
	return invoke<string>('save_live_export', await file.arrayBuffer(), {
		headers: { ...(path !== undefined && { path: encode(path) }), ...(name !== undefined && { name: encode(name) }) },
	});
}

/** Save the live session's recording to `path`, or a new file in the temporary folder, for agents. Desktop only. */
export async function saveLiveExport(path: string | undefined): Promise<string> {
	const { file } = await readLiveRecording();
	return saveAgentFile(file, path);
}

/**
 * Let the user save `file`, with a save dialog on desktop or as a download, and say where it was saved on desktop.
 * `filter` is the kind of file it is, for the save dialog.
 */
export async function saveFileAs(
	file: Blob,
	name: string,
	filter: { name: string; extensions: string[] },
	savedTitle: string,
): Promise<void> {
	if (!STUDIO_DESKTOP) {
		downloadFile(file, name);
		return;
	}

	const path = await save({ defaultPath: name, filters: [filter] });
	if (path === null) {
		return;
	}
	await saveToPath(file, path, savedTitle);
}

async function saveToPath(file: Blob, path: string, savedTitle: string) {
	await saveAgentFile(file, path);
	toastManager.add({
		type: 'success',
		title: savedTitle,
		actionProps: {
			children: detectPlatform() === 'mac' ? 'Show in Finder' : 'Show in File Explorer',
			onClick: () => void revealItemInDir(path),
		},
	});
}

/** Let the user save the live session's recording, throwing an error if it can't be read or saved */
export async function saveLiveData(compressed = false): Promise<void> {
	// Snapshot before opening the dialog so incoming samples don't change the export.
	const { file, name } = await readLiveRecording(!STUDIO_DESKTOP && compressed);
	if (!STUDIO_DESKTOP) {
		downloadFile(file, name);
		return;
	}
	const extension = compressed ? 'wpilog.zst' : 'wpilog';
	const filters = [{ name: compressed ? 'Compressed WPILOG' : 'WPILOG', extensions: [extension] }];
	let path = await save({ defaultPath: compressed ? `${name}.zst` : name, filters });
	// Some native dialogs drop the compound extension when the user renames the file.
	// Confirm the corrected path so the system checks it for overwrites.
	while (path !== null && !path.toLowerCase().endsWith(`.${extension}`)) {
		const stem = path.replace(/\.(?:wpilog(?:\.zst)?|zst)$/iu, '');
		path = await save({ defaultPath: `${stem}.${extension}`, filters }); // oxlint-disable-line no-await-in-loop -- Each dialog needs the previous selection.
	}
	if (path !== null) {
		await saveToPath(compressed ? await compress(file) : file, path, 'Saved live data');
	}
}

export async function exportLive(compressed = true): Promise<void> {
	if (!canExportLive()) {
		return;
	}
	try {
		await saveLiveData(compressed);
	} catch (error) {
		toastManager.add({ type: 'error', title: 'Couldn’t save live data', description: String(error) });
	}
}

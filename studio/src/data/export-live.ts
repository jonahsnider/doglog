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
export async function readLiveRecording(): Promise<{ file: Blob; name: string }> {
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
	return { file: await recording.read(), name: `WPILIB_${day}_${time}.wpilog` };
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
export async function saveLiveData(): Promise<void> {
	// Read first, so it has the data from when the user chose to export
	const { file, name } = await readLiveRecording();
	await saveFileAs(file, name, { name: 'WPILOG', extensions: ['wpilog'] }, 'Exported live data');
}

/** Let the user save the live session's recording as a WPILOG file, with a save dialog on desktop or as a download */
export async function exportLive(): Promise<void> {
	// Ex. the shortcut before the session connected
	if (!canExportLive()) {
		return;
	}
	try {
		await saveLiveData();
	} catch (error) {
		toastManager.add({ type: 'error', title: 'Couldn’t export live data', description: String(error) });
	}
}

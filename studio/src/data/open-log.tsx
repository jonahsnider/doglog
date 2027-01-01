// oxlint-disable max-lines -- Every way logs are opened (pickers, drops, the OS, and links) shares its helpers
import { Code } from '@astryxdesign/core/Code';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { toastManager } from '@/components/toast';
import { logFileExtension } from '@doglog/logs/names';
import { openLogUrl } from '@/data/open-log-url';
import { prepareLogWorker } from '@/data/start-log-worker';
import {
	addRecentLog,
	addRecentLogHandle,
	rememberRecordingPath,
	removeRecentLog,
	removeRecentLogHandle,
	supportsFileHandles,
} from '@/data/recent-logs';
import { type LogSource, openLog, openPendingLog } from '@/data/source';
import { handleFileDrops } from '@/desktop/file-drop';
import { cloudSessionStore } from '@/cloud/session';
import { hasLogParser, parserExtensions, parsersReady } from '@/extensions/log-parsers';
import { offerInstall } from '@/extensions/confirmation';
import { droppedProjectCopy, folderEntries, type ProjectCopy } from '@/three/project-copy';
import { embedded } from '@/embed/mode';
import { isMobileLayout } from '@/lib/mobile-layout';
import {
	addDroppedRobotProject,
	supportsProjectFolders,
	isRobotConfig,
	isRobotProjectFolder,
	offerRobotConfig,
	showDroppedConfigError,
} from '@/three/robot-projects';

const extensionPackage = /\.doglogx$/iu;
function logExtensions(): string[] {
	return [...new Set(['.wpilog', '.wpilogxz', '.zst', '.hoot', '.revlog', ...parserExtensions()])];
}

async function chooseLogWithDialog(): Promise<void> {
	await parsersReady();
	const paths = await openDialog({
		multiple: true,
		filters: [{ name: 'Robot logs', extensions: logExtensions().map((extension) => extension.slice(1)) }],
	});
	await openLogPaths(paths ?? []);
}

/** Pick a log with the File System Access API, which gives a handle that can be kept in the recent logs */
async function chooseLogWithPicker(): Promise<void> {
	let handles: FileSystemFileHandle[];
	try {
		// One invalid suffix makes the browser reject the entire picker. All files remain selectable.
		const extensions = logExtensions().filter((suffix) => suffix.length <= 16 && !suffix.includes('_'));
		handles = await window.showOpenFilePicker!({
			multiple: true,
			types: [{ description: 'Robot logs', accept: { 'application/octet-stream': extensions } }],
		});
	} catch (error) {
		if (error instanceof DOMException && error.name === 'AbortError') {
			// The user closed the picker
			return;
		}
		throw error;
	}
	await openInOrder(handles, openLogHandle);
}

/**
 * Open several logs one after another, so they're added to the source list in the order given. Each one has started
 * loading before the next is opened.
 */
async function openInOrder<T>(items: readonly T[], open: (item: T) => Promise<unknown>): Promise<void> {
	// Opening them at once could add them in any order
	await items.reduce<Promise<unknown>>((previous, item) => previous.then(() => open(item)), Promise.resolve());
}

/** Open a file. `recordingId` never resolves when a log with its name was already open. */
function openIdentified(file: File): { opened: Promise<boolean>; recordingId: Promise<string> } {
	let identified!: (id: string) => void;
	const recordingId = new Promise<string>((resolve) => {
		identified = resolve;
	});
	return { opened: openLog(file, undefined, identified), recordingId };
}

export async function openLogHandle(handle: FileSystemFileHandle): Promise<void> {
	let file: File;
	try {
		file = await handle.getFile();
	} catch (error) {
		// Ex. a recent log that was moved or deleted
		void removeRecentLogHandle(handle);
		toastManager.add({ type: 'error', title: `Couldn't open ${handle.name}`, description: String(error) });
		return;
	}
	const { opened, recordingId } = openIdentified(file);
	if (await opened) {
		void addRecentLogHandle(handle, recordingId);
	}
}

/** Reopen one of the web app's recent logs. Call this during a click, since the browser may ask to read the file again. */
export async function openRecentLogHandle(handle: FileSystemFileHandle): Promise<void> {
	let permission: PermissionState;
	try {
		permission = await handle.queryPermission({ mode: 'read' });
		if (permission === 'prompt') {
			permission = await handle.requestPermission({ mode: 'read' });
		}
	} catch (error) {
		toastManager.add({ type: 'error', title: `Couldn't open ${handle.name}`, description: String(error) });
		return;
	}
	if (permission === 'granted') {
		await openLogHandle(handle);
		return;
	}
	toastManager.add({
		type: 'error',
		title: "Can't read log",
		description: 'Choose the file again to grant access.',
		actionProps: { children: 'Choose file', onClick: chooseLog },
	});
}

/** Let the user pick a local log file to open */
export function chooseLog(): void {
	prepareLogWorker();
	// The desktop app's menu can't open the web file picker, since it only opens during a click or key press in the page
	if (STUDIO_NATIVE) {
		void chooseLogWithDialog();
		return;
	}
	if (supportsFileHandles) {
		void chooseLogWithPicker();
		return;
	}

	const input = document.createElement('input');
	input.type = 'file';
	input.accept = logExtensions().join(',');
	input.multiple = true;
	input.addEventListener('change', () => {
		void openInOrder([...(input.files ?? [])], (file) => openLog(file));
	});
	input.click();
}

/** The first dragged file's MIME type. File names aren't available until drop. */
export function draggedFileType(transfer: DataTransfer | null): string | undefined {
	if (!transfer || !transfer.types.includes('Files')) {
		return undefined;
	}
	const type = Array.from(transfer.items).find((item) => item.kind === 'file')?.type;
	return type === 'application/octet-stream' ? '' : (type ?? '');
}

type OpenedLogTarget = { type: 'path'; value: string } | { type: 'url'; value: string };

/** Open the last file the OS, CLI, or `doglog://open?url=...` link asked the desktop app to open */
async function openTakenLog(): Promise<void> {
	const target = await invoke<OpenedLogTarget | null>('take_opened_log');
	if (target === null) {
		return;
	}
	if (target.type === 'url') {
		await openLogUrl(target.value);
	} else if (STUDIO_DESKTOP && extensionPackage.test(target.value)) {
		await offerInstall(async () => new Uint8Array(await invoke<ArrayBuffer>('read_file', { path: target.value })));
	} else {
		await openLogPath(target.value);
	}
}

/**
 * Open a log from the desktop app's file system, and add it to the recent logs. It's added to the sources before it's
 * read, so it shows at once. Returns whether it was added, or was already open. `onError` gets why it couldn't be
 * opened.
 */
export async function openLogPath(
	path: string,
	onError?: (message: string) => void,
	run?: LogSource['run'],
): Promise<boolean> {
	if (!STUDIO_NATIVE) {
		return false;
	}
	// Wait before checking the name, since an extension may handle .hoot files.
	await parsersReady();
	const pending = openPendingLog(path.split(/[/\\]/u).at(-1)!, onError, run, (id) => rememberRecordingPath(id, path));
	if (pending === null) {
		return false;
	}
	if (pending === undefined) {
		return true;
	}
	prepareLogWorker();
	let contents: ArrayBuffer;
	try {
		// Extension detectors need the original bytes, even if the file starts with XZ magic.
		contents = await invoke<ArrayBuffer>('read_log', { path, raw: hasLogParser(path) });
	} catch (error) {
		// Ex. a recent log that was moved or deleted
		removeRecentLog(path);
		pending.fail(String(error));
		return true;
	}
	if (await pending.load(contents)) {
		addRecentLog(path);
	}
	return true;
}

/** Open logs from the desktop app's file system, added to the sources at once in the order given, see `openLogPath()` */
export async function openLogPaths(paths: readonly string[]): Promise<void> {
	await Promise.all(paths.map((path) => openLogPath(path)));
}

/** Open files the OS asks the desktop app to open, ex. when one is double-clicked */
export async function handleOpenedLogFiles(): Promise<void> {
	await listen('log-opened', () => void openTakenLog());
	// Logs opened before the listener was added, ex. the one that launched the app
	await openTakenLog();
}

/** Whether a file's name or path is a log's */
export function isLogFile(name: string): boolean {
	return logFileExtension.test(name) || hasLogParser(name);
}

/** Logs directly in a dropped folder, by name, see the data-sources spec's open several logs at once */
function byName<T extends { name: string }>(files: T[]): T[] {
	return files.filter((file) => isLogFile(file.name)).toSorted((a, b) => a.name.localeCompare(b.name));
}

/**
 * A dropped folder without logs or a robot config: offer to create its config when it has AdvantageScope robots in it,
 * or say it was ignored.
 */
async function handleUnusedFolder(
	name: string,
	project: { path: string } | { handle: FileSystemDirectoryHandle } | { copy: ProjectCopy },
): Promise<void> {
	if (await offerRobotConfig(project)) {
		return;
	}
	toastManager.add({
		type: 'error',
		title: `${name} has no logs`,
		description: (
			<>
				{"It isn't a robot project either, which has a "}
				<Code size="inherit">doglog.jsonc</Code> file.
			</>
		),
	});
}

/**
 * Open logs dropped on the desktop app's window, and the logs in dropped folders, unless a widget takes them. Dropped
 * robot project folders, or their configs, add their projects.
 */
export function handleDroppedLogPaths(): Promise<void> {
	return handleFileDrops((paths) => {
		void (async () => {
			await parsersReady();
			const projects = new Set<string>();
			const unused: string[] = [];
			const logs: string[] = [];
			for (const [index, files] of (
				await Promise.all(paths.map((path) => invoke<string[]>('folder_files', { path })))
			).entries()) {
				const path = paths[index]!;
				// A file's only file is itself
				const folder = files.length !== 1 || files[0] !== path;
				if (isRobotConfig(path)) {
					projects.add(path.replace(/[/\\][^/\\]*$/u, ''));
				} else if (folder && isRobotProjectFolder(files)) {
					projects.add(path);
				} else if (folder && !files.some((file) => isLogFile(file))) {
					unused.push(path);
				} else {
					logs.push(...files.filter((file) => isLogFile(file)));
				}
			}
			// One at a time so they don't overwrite each other's saved projects
			await openInOrder([...projects], (path) => addDroppedRobotProject({ path }));
			await openInOrder(unused, (path) => handleUnusedFolder(path.split(/[/\\]/u).at(-1)!, { path }));
			await openLogPaths(logs);
		})();
	});
}

type DroppedItem =
	| { file: File; handle: Promise<FileSystemHandle | null> | undefined }
	| { folder: FileSystemDirectoryEntry; handle: Promise<FileSystemHandle | null> | undefined };

/**
 * Whether a dropped `.glb` model offers to set up a Cloud robot: for members in browsers that can't write to folders,
 * outside the phone layout, see the cloud-robot-projects spec's make a Cloud robot from a model
 */
function offersCloudRobot(name: string | undefined): boolean {
	return (
		(name === undefined || /\.glb$/iu.test(name)) &&
		!supportsProjectFolders &&
		!embedded &&
		cloudSessionStore.get() !== null &&
		!isMobileLayout()
	);
}

/**
 * Open dropped logs and the logs in dropped folders, unless a widget has already handled the drop. Dropped models are
 * passed to `offerModel` when Studio offers to set up a Cloud robot from them, see `offersCloudRobot()`.
 */
export function handleLogFileDrop(event: DragEvent, offerModel: (file: File) => void): void {
	const transfer = event.dataTransfer;
	if (event.defaultPrevented || transfer?.types.includes('Files') !== true) {
		return;
	}
	// Don't let the browser navigate to unhandled files.
	event.preventDefault();
	// Files, folders, and their handles have to be read before the event ends
	const dropped = Array.from(transfer.items).flatMap((item): DroppedItem[] => {
		if (item.kind !== 'file') {
			return [];
		}
		const handle = supportsFileHandles ? item.getAsFileSystemHandle?.() : undefined;
		const entry = item.webkitGetAsEntry();
		// Chrome doesn't expose the entry classes, so they're told apart by these
		if (entry?.isDirectory === true) {
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- It's a folder's entry
			return [{ folder: entry as FileSystemDirectoryEntry, handle }];
		}
		const file = item.getAsFile();
		if (file && isRobotConfig(file.name)) {
			showDroppedConfigError(file.name);
			return [];
		}
		if (file && offersCloudRobot(file.name)) {
			offerModel(file);
		}
		return file ? [{ file, handle }] : [];
	});
	void parsersReady().then(() =>
		openInOrder(dropped, async (item) => {
			if ('folder' in item) {
				await openDroppedFolder(item.folder, item.handle);
			} else if (isLogFile(item.file.name)) {
				await openDroppedLog(item.file, item.handle);
			}
		}),
	);
}

async function openDroppedLog(file: File, handle: Promise<FileSystemHandle | null> | undefined): Promise<void> {
	const { opened, recordingId } = openIdentified(file);
	if (!(await opened)) {
		return;
	}
	const resolved = await handle;
	if (resolved && resolved instanceof FileSystemFileHandle) {
		void addRecentLogHandle(resolved, recordingId);
	}
}

/** Open the logs directly in a dropped folder, with their handles when the browser has them so they're kept in recents */
async function openDroppedFolder(
	folder: FileSystemDirectoryEntry,
	handle: Promise<FileSystemHandle | null> | undefined,
): Promise<void> {
	const resolved = await handle;
	if (resolved && resolved instanceof FileSystemDirectoryHandle) {
		const handles: FileSystemFileHandle[] = [];
		for await (const child of resolved.values()) {
			if (child instanceof FileSystemFileHandle) {
				handles.push(child);
			}
		}
		if (isRobotProjectFolder(handles.map((child) => child.name))) {
			await addDroppedRobotProject({ handle: resolved });
		} else if (byName(handles).length === 0) {
			await handleUnusedFolder(resolved.name, { handle: resolved });
		} else {
			await openInOrder(byName(handles), openLogHandle);
		}
		return;
	}
	// Browsers without folder handles can't keep access to a project's folder
	const entries = (await folderEntries(folder)).filter((entry): entry is FileSystemFileEntry => entry.isFile);
	if (isRobotProjectFolder(entries.map((entry) => entry.name))) {
		await addDroppedRobotProject(folder);
		return;
	}
	if (byName(entries).length === 0) {
		try {
			await handleUnusedFolder(folder.name, { copy: await droppedProjectCopy(folder) });
		} catch (error) {
			toastManager.add({ type: 'error', title: "Couldn't read the folder", description: String(error) });
		}
		return;
	}
	const files = await Promise.all(
		byName(entries).map(
			(entry) =>
				new Promise<File>((resolve, reject) => {
					entry.file(resolve, reject);
				}),
		),
	);
	await openInOrder(byName(files), (file) => openLog(file));
}

/** Open files the OS asks the installed web app to open, see `file_handlers` in the web app manifest */
export function handleLaunchedLogFiles(): void {
	window.launchQueue?.setConsumer(({ files }) => {
		const handles = files.filter((handle) => handle instanceof FileSystemFileHandle);
		void openInOrder(handles, (handle) =>
			extensionPackage.test(handle.name)
				? offerInstall(async () => new Uint8Array(await (await handle.getFile()).arrayBuffer()))
				: openLogHandle(handle),
		);
	});
}

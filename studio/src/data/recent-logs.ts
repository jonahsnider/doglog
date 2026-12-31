import { useSelector } from '@tanstack/react-store';
import { createAtom } from '@tanstack/store';
import { invoke } from '@tauri-apps/api/core';
import { get, set, update } from 'idb-keyval';
import * as z from 'zod';
import { createPersistedAtom } from '@/lib/persisted-store';
import { createId } from '@doglog/dashboards/lib/random-id';

const maxRecentLogs = 10;

/** Paths of the logs the desktop app opened most recently, newest first */
export const recentLogsStore = createPersistedAtom('recent-logs', z.array(z.string()).catch([]), []);

export function useRecentLogs(): readonly string[] {
	return useSelector(recentLogsStore);
}

/** A label for each path, the file name, or `folder/file.wpilog` when another log has the same name */
export function recentLogLabels(paths: readonly string[]): string[] {
	const names = paths.map((path) => path.split(/[/\\]/u).at(-1)!);
	return paths.map((path, index) => {
		const name = names[index]!;
		return names.indexOf(name) === names.lastIndexOf(name) ? name : path.split(/[/\\]/u).slice(-2).join('/');
	});
}

export function addRecentLog(path: string): void {
	recentLogsStore.set((paths) => [path, ...paths.filter((other) => other !== path)].slice(0, maxRecentLogs));
	// Also lists it in the Dock icon's menu on macOS and the jump list on Windows
	if (STUDIO_DESKTOP) {
		void invoke('note_recent_log', { path });
	}
}

export function removeRecentLog(path: string): void {
	recentLogsStore.set((paths) => paths.filter((other) => other !== path));
}

/** Where the desktop app last read each recording, newest first, to open references to one that was closed */
const recordingPathsStore = createPersistedAtom(
	'recording-paths',
	z.array(z.object({ id: z.string(), path: z.string() })).catch([]),
	[],
	{ saveInitial: false },
);

export function rememberRecordingPath(id: string, path: string): void {
	recordingPathsStore.set((saved) =>
		[{ id, path }, ...saved.filter((other) => other.id !== id && other.path !== path)].slice(0, 200),
	);
}

/** Where a recording was last read, which can have another file by now */
export function recordingPath(id: string): string | undefined {
	return recordingPathsStore.get().find((saved) => saved.id === id)?.path;
}

export function clearRecentLogs(): void {
	recentLogsStore.set([]);
	recordingPathsStore.set([]);
	if (STUDIO_DESKTOP) {
		void invoke('clear_recent_logs');
	}
	if (supportsFileHandles) {
		void saveRecentLogHandles([]);
	}
}

/** Whether the web app can keep access to opened files, so it can list recent logs. Only Chromium browsers can. */
export const supportsFileHandles = !STUDIO_NATIVE && 'showOpenFilePicker' in globalThis;

// Handles can't be saved to localStorage, but IndexedDB can store them
const handlesKey = 'doglog-studio:recent-log-handles';

interface RecentLogHandle {
	/** Handles don't have an ID or path to tell them apart */
	id: string;
	handle: FileSystemFileHandle;
	/** What identifies its contents, once they were read */
	recordingId?: string;
}

/** The logs the web app opened most recently, newest first */
const recentLogHandlesStore = createAtom<readonly RecentLogHandle[] | undefined>(supportsFileHandles ? undefined : []);

async function loadRecentLogHandles(): Promise<void> {
	recentLogHandlesStore.set((await get<RecentLogHandle[]>(handlesKey).catch(() => undefined)) ?? []);
}

if (supportsFileHandles) {
	void loadRecentLogHandles();
	// Other tabs may have changed the list
	window.addEventListener('focus', () => void loadRecentLogHandles());
}

export function useRecentLogHandles(): readonly RecentLogHandle[] | undefined {
	return useSelector(recentLogHandlesStore);
}

async function otherHandles(handle: FileSystemFileHandle): Promise<RecentLogHandle[]> {
	const handles = (await get<RecentLogHandle[]>(handlesKey)) ?? [];
	const same = await Promise.all(handles.map((other) => other.handle.isSameEntry(handle)));
	return handles.filter((_, index) => same[index] === false);
}

async function saveRecentLogHandles(handles: readonly RecentLogHandle[]): Promise<void> {
	await set(handlesKey, handles);
	recentLogHandlesStore.set(handles);
}

/** `recordingId` never resolves for a file that can't be identified by its contents */
export async function addRecentLogHandle(handle: FileSystemFileHandle, recordingId: Promise<string>): Promise<void> {
	const recent: RecentLogHandle = { id: createId(), handle };
	await saveRecentLogHandles([recent, ...(await otherHandles(handle))].slice(0, maxRecentLogs));
	const id = await recordingId;
	await update<RecentLogHandle[]>(handlesKey, (handles = []) =>
		handles.map((other) => (other.id === recent.id ? { ...other, recordingId: id } : other)),
	);
	await loadRecentLogHandles();
}

/** The recent log with a recording's contents, when the web app can still read it */
export async function recordingHandle(id: string): Promise<FileSystemFileHandle | undefined> {
	const handles = supportsFileHandles ? await get<RecentLogHandle[]>(handlesKey) : undefined;
	return handles?.find((recent) => recent.recordingId === id)?.handle;
}

export async function removeRecentLogHandle(handle: FileSystemFileHandle): Promise<void> {
	await saveRecentLogHandles(await otherHandles(handle));
}

// oxlint-disable max-lines -- Uploading from sync and from members, and sharing the status with other windows, use the same queue
// oxlint-disable no-await-in-loop -- Uploads go one at a time, so each gets the whole connection
// Uploads logs from the sync folder and files members add to the team's storage, see the log-sync spec's upload synced
// logs and the log-storage spec's upload logs and videos. In the desktop app one window uploads and the others show what
// it's doing, like sync. Mobile uploads only the files selected for each batch. Each browser tab uploads its own files.
import { useSelector } from '@tanstack/react-store';
import { createAtom } from '@tanstack/store';
import { invoke } from '@tauri-apps/api/core';
import { join } from '@tauri-apps/api/path';
import * as z from 'zod';
import { toastManager } from '@/components/toast';
import { createPersistedAtom } from '@/lib/persisted-store';
import type { ChosenFile } from '@/storage/choose-files';
import { type UploadSource, createStorage, permissionDenied } from '@/storage/client';
import { joinPath } from '@/storage/connection';
import { type Listing, canReach, listingQuery, queryClient, refreshListing, storedLogs } from '@/storage/listing';
import { isAddable, isLogFileName, isVideoFile, unsortedFolder } from '@/storage/format';
import { type Change, cloudRunsStore, queueChanges, recentFrom } from '@/storage/cloud-runs';
import { fetchRunsAt } from '@/storage/cloud-runs-fetch';
import { type RunRef, groupFiles } from '@/storage/reconcile';
import { logDetails, summarizeLog } from '@/storage/run-details';
import { writePoster } from '@/storage/video-files';
import { type TeamStorage, teamStorageStore } from '@/storage/team-storage';
import { parseLogName } from '@doglog/logs/names';
import { groupRecordings, runFolders } from '@doglog/logs/groups';
import { type PlannedLogs, type SyncFolder, folderStore, plannedStore } from '@/sync/sync';
import { syncSettingsStore } from '@/sync/sync-settings';

export type UploadStatus =
	| { type: 'no-storage' }
	/** The web app can't reach the team's storage */
	| { type: 'desktop-only' }
	| { type: 'read-only' }
	| { type: 'denied' }
	| { type: 'paused'; waiting: number }
	/** Storage can't be reached, ex. without internet at an event */
	| { type: 'offline'; waiting: number; error: string }
	| {
			type: 'uploading';
			name: string;
			/** Path in storage */
			path: string;
			uploaded: number;
			size: number;
			/** Files waiting after this one */
			waiting: number;
	  }
	| { type: 'up-to-date' }
	| { type: 'error'; message: string; waiting: number };

/** A file to upload */
interface Upload extends UploadSource {
	name: string;
	/** Path in storage */
	path: string;
	/** Whether it's a log, which is added to Cloud with its run's details */
	log: boolean;
	/** Whether it's from the sync folder, rather than added by a member */
	synced: boolean;
	/** Runs uploads follow moved logs. Files uploads keep the selected destination. */
	runLog?: boolean | undefined;
	queuedPath?: string;
	/** For a video, what Cloud keeps about it, saved with its poster once it's uploaded */
	video?: VideoInfo;
}

/** A video's camera, sync, and run, see the log-storage spec's videos */
export interface VideoInfo {
	camera: string;
	offset: number;
	run: RunRef;
}

const videoInfoSchema = z
	.object({
		camera: z.string(),
		offset: z.number(),
		run: z.union([
			z.object({ id: z.custom<Extract<RunRef, { id: unknown }>['id']>((id) => typeof id === 'string') }),
			z.object({ key: z.string() }),
		]),
	})
	.optional();

/** Files added in the desktop app, kept until they're uploaded, including after Studio restarts. Shared by every window. */
const addedUploadsStore = createPersistedAtom(
	'storage-uploads',
	z
		.array(
			z.object({
				localPath: z.string(),
				path: z.string(),
				size: z.number(),
				runLog: z.boolean().optional(),
				video: videoInfoSchema,
			}),
		)
		.catch([]),
	[],
);
/** Files chosen in the web app, uploaded while the page stays open */
const webUploadsStore = createAtom<{ file: File; path: string; runLog: boolean; video?: VideoInfo }[]>([]);

export const statusStore = createAtom<UploadStatus>({ type: 'no-storage' });

export function useUploadStatus(): UploadStatus {
	return useSelector(statusStore);
}

/** Upload chosen files to paths in the team's storage, with a video's camera, sync, and run */
export function addUploads(files: readonly (ChosenFile & { path: string; video?: VideoInfo })[], runLog = false) {
	const destinations = files
		.filter((file) => isLogFileName(file.name.toLowerCase()))
		.map((file) => (runLog ? file.name : file.path));
	if (new Set(destinations).size !== destinations.length) {
		toastManager.add({ type: 'error', title: 'Choose only one copy of each log.' });
		return;
	}
	const fromDisk = files.flatMap(({ path, size, video, ...file }) =>
		'localPath' in file ? [{ path, localPath: file.localPath, size, runLog, video }] : [],
	);
	const chosen = files.flatMap(({ path, video, ...file }) =>
		'file' in file ? [{ path, file: file.file, runLog, video }] : [],
	);
	if (fromDisk.length > 0) {
		addedUploadsStore.set((uploads) => [...uploads, ...fromDisk]);
	}
	if (chosen.length > 0) {
		webUploadsStore.set((uploads) => [...uploads, ...chosen]);
	}
}

/**
 * Uploads the logs among files a member added to the run folders their names call for, without asking, see the
 * log-storage spec's upload logs and videos. Returns the videos, which need their run and camera chosen first.
 */
export function uploadLogs(files: readonly ChosenFile[]): ChosenFile[] {
	const logs = files.filter((file) => isLogFileName(file.name));
	const folders = runFolders(logs.map((file) => file.name));
	addUploads(
		logs.map((file) =>
			Object.assign(file, {
				path: joinPath(folders.get(file.name) ?? unsortedFolder(new Date(file.modified)), file.name),
			}),
		),
		true,
	);
	if (files.some((file) => !isAddable(file.name))) {
		toastManager.add({
			type: 'error',
			title: 'Only logs and videos can be added to runs',
			description: 'Use Files to upload other files.',
		});
	}
	return files.filter((file) => isVideoFile(file.name));
}

const retryDelay = 30_000;
const checkDelay = 60_000;
let wake: () => void = () => {};
let controller = new AbortController();
let uploadDenied = false;
let channel: BroadcastChannel | undefined;

function retryDeniedUpload() {
	uploadDenied = false;
	wake();
}

// oxlint-disable-next-line unicorn/require-post-message-target-origin -- Broadcast channels have no origin argument
const post = (message: Message) => channel?.postMessage(message);

export function retryUploads() {
	// The desktop window showing the button may not own the upload queue.
	post({ type: 'retry' });
	retryDeniedUpload();
}

async function sleep(ms: number): Promise<void> {
	await new Promise<void>((resolve) => {
		const timer = Number.isFinite(ms) ? setTimeout(resolve, ms) : undefined;
		wake = () => {
			clearTimeout(timer);
			resolve();
		};
	});
	wake = () => {};
}

const nameOf = (path: string) => path.split(/[/\\]/u).at(-1)!;

/**
 * Logs in the sync folder to upload: finished ones, meaning the robot started a newer run and the copy has caught up,
 * that storage doesn't have at least as much of.
 */
function syncedLogUploads(folder: SyncFolder | undefined, planned: PlannedLogs, listing: Listing): Promise<Upload[]> {
	if (!folder) {
		return Promise.resolve([]);
	}
	const unfinished = new Set(planned.logs.filter((log) => log.state !== 'synced').map((log) => log.name));
	const names = [...folder.logs.map((log) => log.name), ...planned.logs.map((log) => log.name)];
	const runs = groupRecordings(names);
	const newest = names.toSorted(
		(a, b) => (parseLogName(b)?.date.getTime() ?? 0) - (parseLogName(a)?.date.getTime() ?? 0),
	)[0];
	const newestRun = newest === undefined ? undefined : runs.get(newest)?.key;
	const stored = storedLogs(listing);

	const logs = folder.logs.filter((log) => {
		const run = runs.get(log.name);
		return (
			run !== undefined &&
			run.key !== newestRun &&
			!unfinished.has(log.name) &&
			(stored.get(log.name)?.size ?? -1) < log.size
		);
	});
	return Promise.all(
		logs.map(async (log) => {
			const localPath = await join(folder.path, log.dir, log.name);
			return {
				id: `${localPath}:${log.size}`,
				name: log.name,
				size: log.size,
				localPath,
				// A smaller copy in storage is replaced where it is, in case someone moved it
				path: stored.get(log.name)?.path ?? `${log.dir === '' ? runs.get(log.name)!.folder : log.dir}/${log.name}`,
				log: true,
				synced: true,
			};
		}),
	);
}

function addedUploads(): Upload[] {
	return [
		...addedUploadsStore.get().map(({ localPath, path, size, video, runLog }) => ({
			runLog,
			id: `${localPath}:${size}`,
			name: nameOf(localPath),
			size,
			localPath,
			path,
			log: isLogFileName(path.toLowerCase()),
			synced: false,
			video,
		})),
		...webUploadsStore.get().map(({ file, path, video, runLog }) => ({
			runLog,
			id: `${path}:${file.name}:${file.size}:${file.lastModified}`,
			name: file.name,
			size: file.size,
			file,
			path,
			log: isLogFileName(path.toLowerCase()),
			synced: false,
			video,
		})),
	];
}

function removeAdded(upload: Upload): void {
	if (upload.file) {
		webUploadsStore.set((uploads) => uploads.filter(({ file }) => file !== upload.file));
	} else {
		addedUploadsStore.set((uploads) =>
			uploads.filter(
				({ localPath, path }) => localPath !== upload.localPath || path !== (upload.queuedPath ?? upload.path),
			),
		);
	}
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Add an uploaded log to Cloud in its run, with the run's details from a robot log */
async function addLog(upload: Upload, run: RunRef | undefined, signal: AbortSignal): Promise<void> {
	let summary;
	if (logDetails(upload.name, undefined) !== undefined) {
		try {
			const contents = upload.file
				? await upload.file.arrayBuffer()
				: STUDIO_NATIVE
					? await invoke<ArrayBuffer>('read_log', { path: upload.localPath })
					: undefined;
			if (contents !== undefined) {
				summary = await summarizeLog(contents);
			}
		} catch {
			// Cloud still has the log, its details are worked out when a member opens it
		}
	}
	signal.throwIfAborted();
	const change: Change = { type: 'add', kind: 'log', path: upload.path, size: upload.size, run };
	const details = logDetails(upload.name, summary);
	queueChanges([details ? { ...change, details } : change]);
}

/** Upload what's waiting once, returns how long to wait before checking again */
async function uploadOnce(): Promise<number> {
	const team = teamStorageStore.get();
	if (!team) {
		statusStore.set({ type: 'no-storage' });
		return Number.POSITIVE_INFINITY;
	}
	if (!canReach(team.connection)) {
		statusStore.set({ type: 'desktop-only' });
		return Number.POSITIVE_INFINITY;
	}

	if (uploadDenied) {
		return Number.POSITIVE_INFINITY;
	}
	if (team.connection.restriction === 'read-only') {
		statusStore.set({ type: 'read-only' });
		return Number.POSITIVE_INFINITY;
	}

	const hasAdded = addedUploadsStore.get().length > 0 || webUploadsStore.get().length > 0;
	let listing: Listing;
	try {
		listing = await queryClient.query({ ...listingQuery(team.connection), staleTime: hasAdded ? 0 : 5000 });
	} catch (error) {
		listing = { files: [], at: 0, error: errorMessage(error) };
	}
	const added = addedUploads();
	if (!hasAdded && added.length > 0) {
		return 0;
	}
	const uploads = [
		...added,
		...(STUDIO_NATIVE ? await syncedLogUploads(folderStore.get(), plannedStore.get(), listing) : []),
	];
	if (!syncSettingsStore.get().uploadsEnabled) {
		statusStore.set({ type: 'paused', waiting: uploads.length });
		return Number.POSITIVE_INFINITY;
	}
	if (listing.error !== undefined) {
		statusStore.set({ type: 'offline', waiting: uploads.length, error: listing.error });
		return retryDelay;
	}
	if (uploads.length === 0) {
		statusStore.set({ type: 'up-to-date' });
		return checkDelay;
	}

	if (teamStorageStore.get() !== team) {
		return 0;
	}
	controller = new AbortController();
	try {
		const pending = hasAdded ? pendingUploads(uploads, listing, removeAdded) : uploads;
		await uploadBatch(team, pending, controller.signal, removeAdded);
	} catch (error) {
		if (controller.signal.aborted) {
			return 0;
		}
		if (permissionDenied(error)) {
			uploadDenied = true;
			statusStore.set({ type: 'denied' });
			return Number.POSITIVE_INFINITY;
		}
		return retryDelay;
	}
	return 0;
}

function pendingUploads(uploads: Upload[], listing: Listing, discard?: (upload: Upload) => void): Upload[] {
	const stored = storedLogs(listing);
	const sizes = new Map(listing.files.map((file) => [file.path, file.size]));
	const pending: Upload[] = [];
	for (const upload of uploads) {
		if (upload.log) {
			const existing = upload.runLog === true ? stored.get(upload.name) : undefined;
			if (existing) {
				upload.queuedPath = upload.path;
				upload.path = existing.path;
			}
			if ((sizes.get(upload.path) ?? -1) >= upload.size) {
				if (!upload.synced) {
					discard?.(upload);
				}
				continue;
			}
			sizes.set(upload.path, upload.size);
		}
		pending.push(upload);
	}
	return pending;
}

/** Native file handles expire when the batch finishes. Return the number of files actually transferred. */
export async function uploadNativeLogs(
	logs: readonly { localPath: string; name: string; size: number; fingerprint: string }[],
	team: TeamStorage,
	signal: AbortSignal,
): Promise<number> {
	if (team.connection.restriction === 'read-only') {
		statusStore.set({ type: 'read-only' });
		throw new Error('Your team’s storage is read-only.');
	}
	const names = logs.map((log) => log.name);
	if (new Set(names).size !== logs.length) {
		throw new Error('Choose only one copy of each log.');
	}
	const folders = runFolders(names);
	const fallback = unsortedFolder(new Date());
	const uploads = logs.map(({ localPath, name, size, fingerprint }) => {
		if (
			!isLogFileName(name.toLowerCase()) ||
			nameOf(name) !== name ||
			!Number.isSafeInteger(size) ||
			size < 0 ||
			typeof fingerprint !== 'string' ||
			!/^[0-9a-f]{64}$/u.test(fingerprint)
		) {
			throw new Error('Choose a valid log file.');
		}
		return {
			// Resolve the destination after pendingUploads follows any moves in storage.
			get id(): string {
				return JSON.stringify(['native', team.teamId, this.path, size, fingerprint]);
			},
			localPath,
			name,
			size,
			path: joinPath(folders.get(name) ?? fallback, name),
			runLog: true,
			log: true,
			synced: false,
		};
	});
	try {
		signal.throwIfAborted();
		const files = await createStorage(team.connection).list();
		signal.throwIfAborted();
		const pending = pendingUploads(uploads, { files, at: Date.now() });
		await uploadBatch(team, pending, signal);
		statusStore.set({ type: 'up-to-date' });
		return pending.length;
	} catch (error) {
		if (signal.aborted) {
			statusStore.set({ type: 'no-storage' });
		} else if (permissionDenied(error)) {
			statusStore.set({ type: 'denied' });
		}
		throw error;
	}
}

async function uploadBatch(
	team: TeamStorage,
	uploads: Upload[],
	signal: AbortSignal,
	onAdded?: (upload: Upload) => void,
) {
	const storage = createStorage(team.connection);
	// Logs uploaded together group with each other, ex. a HOOT log with the robot log it overlaps. A log Cloud already
	// has, ex. a bigger copy replacing a smaller one, stays in its run.
	// Older runs aren't on every device, so ones in the folders logs upload to load first
	const from = recentFrom();
	const folders = new Set(
		uploads.flatMap((upload) => (upload.path < from ? [upload.path.split('/').slice(0, -1).join('/')] : [])),
	);
	await Promise.all([...folders].map((folder) => fetchRunsAt(folder).catch(() => {})));
	const cloud = cloudRunsStore.get();
	const known = cloud?.teamId === team.teamId ? cloud : { teamId: team.teamId, runs: [], files: [] };
	const inCloud = new Set(known.files.map((file) => file.path));
	const runs = groupFiles(
		known,
		uploads.filter((upload) => upload.log && !inCloud.has(upload.path)).map((upload) => upload.path),
	);
	for (const [index, upload] of uploads.entries()) {
		signal.throwIfAborted();
		const status = { type: 'uploading', name: upload.name, path: upload.path, size: upload.size } as const;
		const waiting = uploads.length - index - 1;
		statusStore.set({ ...status, uploaded: 0, waiting });
		try {
			// react-doctor-disable-next-line react-doctor/async-await-in-loop -- One transfer at a time shares a single progress bar
			const done = await storage.upload(
				upload.path,
				upload,
				(uploaded) => statusStore.set({ ...status, uploaded, waiting }),
				signal,
			);
			signal.throwIfAborted();
			if (!done) {
				throw new Error('The upload stopped.');
			}
			if (upload.log) {
				await addLog(upload, runs.get(upload.path), signal);
			}
			if (upload.video) {
				const { camera, offset, run } = upload.video;
				queueChanges([{ type: 'add', kind: 'video', path: upload.path, size: upload.size, run, camera, offset }]);
				await writePoster(storage, upload.path, upload);
			}
			if (!upload.synced) {
				onAdded?.(upload);
			}
		} catch (error) {
			if (!signal.aborted) {
				statusStore.set({ type: 'error', message: errorMessage(error), waiting: waiting + 1 });
			}
			throw error;
		} finally {
			refreshListing();
		}
	}
	signal.throwIfAborted();
}

async function uploadLoop(): Promise<never> {
	for (;;) {
		await sleep(await uploadOnce());
	}
}

type Message = { type: 'retry' } | { type: 'hello' } | { type: 'state'; status: UploadStatus };

/** Upload to the team's storage for as long as Studio is open */
export async function runUploads(): Promise<void> {
	let enabled = syncSettingsStore.get().uploadsEnabled;
	syncSettingsStore.subscribe((settings) => {
		if (settings.uploadsEnabled !== enabled) {
			enabled = settings.uploadsEnabled;
			uploadDenied = false;
			// Pausing stops the upload in progress right away
			controller.abort();
			wake();
		}
	});
	teamStorageStore.subscribe(() => {
		uploadDenied = false;
		controller.abort();
		wake();
	});
	addedUploadsStore.subscribe(() => wake());
	webUploadsStore.subscribe(() => wake());
	folderStore.subscribe(() => wake());

	if (!STUDIO_NATIVE) {
		await uploadLoop();
		return;
	}

	// One window uploads, the others show what it's doing
	channel = new BroadcastChannel('doglog-studio:uploads');
	let uploading = false;
	channel.addEventListener('message', ({ data }: MessageEvent<Message>) => {
		if (data.type === 'retry' && uploading) {
			retryDeniedUpload();
		} else if (data.type === 'state' && !uploading) {
			statusStore.set(data.status);
		} else if (data.type === 'hello' && uploading) {
			post({ type: 'state', status: statusStore.get() });
		}
	});
	post({ type: 'hello' });
	await navigator.locks.request('doglog-studio:uploads', async () => {
		uploading = true;
		statusStore.subscribe((status) => post({ type: 'state', status }));
		await uploadLoop();
	});
}

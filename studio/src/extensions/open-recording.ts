// Opens the log a `SourceResourceRef` refers to, from this device or Cloud
import { invoke } from '@tauri-apps/api/core';
import { cloudSessionStore } from '@/cloud/session';
import { openLogHandle, openLogPath } from '@/data/open-log';
import { recordingHandle, recordingPath } from '@/data/recent-logs';
import { type LogSource, type Source, closeLog, getSources, subscribeSource } from '@/data/source-store';
import { cachedCloudRuns, cloudRunsStore } from '@/storage/cloud-runs';
import { canReach } from '@/storage/listing';
import { openRun } from '@/storage/open-run';
import { cloudRuns } from '@/storage/runs';
import { teamStorageStore } from '@/storage/team-storage';
import type { SourceResourceRef } from '../../../packages/extension-sdk/src/resources';
import { cloudFile, findSource } from './source-refs';

/** A resource the user can still open by choosing its file, ex. since it was moved, signing in or using the desktop app */
export class ResourceNeedsUserError extends Error {
	readonly needs: 'file' | 'sign-in' | 'desktop-app';
	constructor(needs: ResourceNeedsUserError['needs'], message: string) {
		super(message);
		this.needs = needs;
	}
}

export function signInRequired(): ResourceNeedsUserError {
	return new ResourceNeedsUserError('sign-in', 'Sign in to Cloud to open this.');
}

/** Resolves once `read` returns something, or with `undefined` after 15 seconds, like links that wait for Cloud */
export function waitFor<T>(
	read: () => T | undefined,
	subscribe: (check: () => void) => () => void,
): Promise<T | undefined> {
	return new Promise((resolve) => {
		const finish = (value: T | undefined) => {
			stop();
			clearTimeout(timer);
			resolve(value);
		};
		const stop = subscribe(() => {
			const value = read();
			if (value !== undefined) {
				finish(value);
			}
		});
		const timer = setTimeout(() => finish(undefined), 15_000);
		const value = read();
		if (value !== undefined) {
			finish(value);
		}
	});
}

/** `undefined` while it's still loading, or a log that might turn out to be it is */
function loadedSource(ref: SourceResourceRef): { source: Source | undefined } | undefined {
	const source = findSource(ref);
	if (source && source.status !== 'loading') {
		return { source };
	}
	const pending = getSources().logs.some((log) => log.status === 'loading' || log.recordingId === undefined);
	return pending ? undefined : { source: undefined };
}

/** Resolves once a source has loaded, or with `undefined` when none of the logs still loading turn out to be it */
function whenLoaded(ref: SourceResourceRef): Promise<Source | undefined> {
	return new Promise((resolve) => {
		const initial = loadedSource(ref);
		if (initial) {
			resolve(initial.source);
			return;
		}
		const stop = subscribeSource(() => {
			const result = loadedSource(ref);
			if (result) {
				stop();
				resolve(result.source);
			}
		});
	});
}

/**
 * Once `open` has opened a log from a saved location, returns it if it's the recording. A location can have a different
 * log by now, which is closed again.
 */
async function openIfRecording(
	ref: SourceResourceRef,
	open: () => Promise<unknown>,
	isAtLocation: (log: LogSource) => boolean,
): Promise<Source | undefined> {
	const before = new Set(getSources().logs.map((log) => log.id));
	await open();
	const source = await whenLoaded(ref);
	if (!source) {
		for (const log of getSources().logs) {
			if (!before.has(log.id) && isAtLocation(log)) {
				closeLog(log.id);
			}
		}
	}
	return source;
}

/** A recent log the browser still lets Studio read. Asking for access only works right after a click. */
async function readableHandle(recording: string): Promise<FileSystemFileHandle | undefined> {
	const handle = await recordingHandle(recording);
	try {
		if (
			handle &&
			((await handle.queryPermission({ mode: 'read' })) === 'granted' ||
				(await handle.requestPermission({ mode: 'read' })) === 'granted')
		) {
			// Throws if it was moved or deleted
			await handle.getFile();
			return handle;
		}
	} catch {
		// Chosen again instead
	}
	return undefined;
}

async function exists(path: string): Promise<boolean> {
	try {
		await invoke('file_version', { path });
		return true;
	} catch {
		return false;
	}
}

/** Open a recording from where this device last read it */
async function openLocalRecording(ref: SourceResourceRef): Promise<Source | undefined> {
	if (STUDIO_NATIVE) {
		const path = recordingPath(ref.id);
		// Checked first, since opening a missing file shows its own error
		if (path === undefined || !(await exists(path))) {
			return undefined;
		}
		const name = path.split(/[/\\]/u).at(-1);
		return openIfRecording(
			ref,
			() => openLogPath(path),
			(log) => log.fileName === name,
		);
	}
	const handle = await readableHandle(ref.id);
	return (
		handle &&
		openIfRecording(
			ref,
			() => openLogHandle(handle),
			(log) => log.fileName === handle.name,
		)
	);
}

async function openCloudRecording(
	ref: SourceResourceRef,
	{ run: runId, file }: { run: string; file: string },
): Promise<Source | undefined> {
	if (!cloudSessionStore.get() && !teamStorageStore.get()) {
		throw signInRequired();
	}
	// Cloud sends the connection once this device can read it, see the team-secret spec
	const storage = await waitFor(
		() => teamStorageStore.get() ?? undefined,
		(check) => teamStorageStore.subscribe(check).unsubscribe,
	);
	if (!storage) {
		return undefined;
	}
	if (!canReach(storage.connection)) {
		throw new ResourceNeedsUserError('desktop-app', 'Your team’s storage needs the desktop app.');
	}
	await cachedCloudRuns;
	const find = () => {
		const cloud = cloudRunsStore.get();
		const run = cloud && cloudRuns(cloud, undefined).find((item) => item.id === runId);
		const log = run?.logs.find((item) => item.fileId === file);
		return run && log && { run, log };
	};
	let found = find();
	if (!found) {
		// Older runs aren't on every device
		const { fetchRuns } = await import('@/storage/cloud-runs-fetch');
		await fetchRuns([runId]);
		found = await waitFor(find, (check) => cloudRunsStore.subscribe(check).unsubscribe);
	}
	if (!found) {
		return undefined;
	}
	const { run, log: stored } = found;
	return openIfRecording(
		ref,
		() => openRun(run, [stored]),
		(log) => cloudFile(log)?.file === file,
	);
}

export async function openSource(ref: SourceResourceRef): Promise<Source> {
	// A log that's still loading can turn out to be the recording
	const open = ref.kind === 'recording' || findSource(ref) ? await whenLoaded(ref) : undefined;
	if (open) {
		return open;
	}
	if (ref.kind === 'session') {
		throw new Error('This source was closed.');
	}
	const source = (await openLocalRecording(ref)) ?? (ref.cloud && (await openCloudRecording(ref, ref.cloud)));
	if (!source) {
		throw new ResourceNeedsUserError('file', `Couldn’t find ${ref.name ?? 'the log'}.`);
	}
	return source;
}

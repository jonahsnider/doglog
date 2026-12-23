// The team's runs from Cloud on this device, and the changes to them waiting to be sent, see the log-storage spec's
// Cloud keeps the runs and changes without Cloud. Kept free of Convex imports, `cloud-runs-sync.tsx` talks to Cloud.
import { useSelector } from '@tanstack/react-store';
import { createAtom } from '@tanstack/store';
import { get, set } from 'idb-keyval';
import * as z from 'zod';
import { createPersistedAtom } from '@/lib/persisted-store';
import { listingCache, teamStorageStore } from '@/storage/team-storage';
import type { Change, ListedFile, ListedRun } from '../../../cloud/convex/runs';

export type { Change, ListedFile, ListedRun };

export interface CloudRuns {
	teamId: string;
	runs: ListedRun[];
	files: ListedFile[];
}

/** How far this device's copy is synced with each of Cloud's tables, by commit timestamp */
export type SyncPosition = Record<'runs' | 'runFiles' | 'runDeletions', bigint>;

/** The team's runs as Cloud last sent them, and how far they're synced */
export interface SyncedRuns extends CloudRuns {
	position: SyncPosition;
	/** When this device was last caught up with Cloud, in milliseconds since the Unix epoch */
	syncedAt: number;
}

/** The team's runs as Cloud last sent them, kept so the Logs page works without reaching Cloud */
export const cloudRunsStore = createAtom<SyncedRuns | undefined>(undefined);
const cacheKey = 'cloud-runs';
async function loadCached(): Promise<void> {
	const cached = await get<SyncedRuns | CloudRuns>(cacheKey, listingCache);
	// Copies from before Studio synced only changes don't say how far they're synced, so they're synced again
	if (cached && 'position' in cached && cloudRunsStore.get() === undefined) {
		cloudRunsStore.set(cached);
	}
}
/** Resolves once the copy kept on this device is loaded, a device that can't read it syncs without it */
export const cachedCloudRuns = loadCached().catch(() => {});
export const loadingCloudRuns = createAtom(true);
void cachedCloudRuns.then(() => loadingCloudRuns.set(false));

export function setCloudRuns(runs: SyncedRuns | undefined): void {
	cloudRunsStore.set(runs);
	void set(cacheKey, runs, listingCache);
}

/**
 * Where recent runs start in path order: last season's folder, ex. `2026/`. Devices sync the runs with files from there
 * on, which is this season and last in the folder layout, and load others when they're needed. See the log-storage
 * spec's recent runs.
 */
export const recentFrom = () => `${new Date().getFullYear() - 1}/`;

/** Runs, with every file in them, and files that aren't in a run, added to `state` */
export function withRuns(state: CloudRuns, { runs, files }: Pick<CloudRuns, 'runs' | 'files'>): CloudRuns {
	if (runs.length + files.length === 0) {
		return state;
	}
	const byId = new Map(state.runs.map((run) => [run.id, run]));
	const filesById = new Map(state.files.map((file) => [file.id, file]));
	for (const run of runs) {
		byId.set(run.id, run);
	}
	for (const file of files) {
		filesById.set(file.id, file);
	}
	return { ...state, runs: [...byId.values()], files: [...filesById.values()] };
}

/** Keep runs Cloud sent for something on this device, ex. older runs, on it from now on */
export function holdRuns(teamId: string, found: Pick<CloudRuns, 'runs' | 'files'>): void {
	const current = cloudRunsStore.get();
	if (current?.teamId === teamId) {
		setCloudRuns({ ...current, ...withRuns(current, found) });
	}
}

/** Changes to the team's runs that Cloud hasn't confirmed, kept after Studio restarts. Shared by every window. */
export const pendingChangesStore = createPersistedAtom(
	'storage-changes',
	z.array(z.object({ teamId: z.string(), change: z.custom<Change>((value) => typeof value === 'object') })).catch([]),
	[],
);

// Signing out or leaving the team forgets them, see `clearTeamStorage()`
teamStorageStore.subscribe((storage) => {
	if (storage === null) {
		cloudRunsStore.set(undefined);
		pendingChangesStore.set([]);
	}
});

/** Change the team's runs, in Cloud once it's reached */
export function queueChanges(changes: readonly Change[]): void {
	const teamId = teamStorageStore.get()?.teamId;
	if (teamId !== undefined && changes.length > 0) {
		pendingChangesStore.set((pending) => [...pending, ...changes.map((change) => ({ teamId, change }))]);
	}
}

const matches = (file: ListedFile, ref: { id: string } | { path: string }) =>
	'id' in ref ? file.id === ref.id : file.path === ref.path;

/** Show changes to videos and removals right away, before Cloud confirms them */
function withPending(runs: CloudRuns, pending: readonly Change[]): CloudRuns {
	let { files } = runs;
	let list = runs.runs;
	for (const change of pending) {
		if (change.type === 'update') {
			const { camera, offset, youtube } = change;
			const update = Object.fromEntries(
				Object.entries({ camera, offset, youtube }).filter(([, value]) => value !== undefined),
			);
			files = files.map((file) => (matches(file, change.file) ? { ...file, ...update } : file));
		} else if (change.type === 'remove') {
			files = files.filter((file) => !matches(file, change.file));
		} else if (change.type === 'removeRun') {
			files = files.filter((file) => file.runId !== change.run);
			list = list.filter((run) => run.id !== change.run);
		}
	}
	return { ...runs, runs: list, files };
}

/** The team's runs from Cloud with changes this device made, `undefined` until Cloud first sends them */
export function useCloudRuns(): CloudRuns | undefined {
	const teamId = useSelector(teamStorageStore, (storage) => storage?.teamId);
	const runs = useSelector(cloudRunsStore);
	const pending = useSelector(pendingChangesStore);
	if (!runs || runs.teamId !== teamId) {
		return undefined;
	}
	if (pending.length === 0) {
		return runs;
	}
	return withPending(
		runs,
		pending.filter((item) => item.teamId === teamId).map((item) => item.change),
	);
}

/** A supplementary recording may fill gaps in a run without replacing details from its robot log. */
export function supplyRunDetails(id: ListedRun['id'], details: Extract<Change, { type: 'details' }>['details']) {
	const cloud = cloudRunsStore.get();
	if (!cloud || cloud.teamId !== teamStorageStore.get()?.teamId) {
		return;
	}
	const current = cloud.runs.find((item) => item.id === id);
	if (!current) {
		return;
	}
	const missing = Object.fromEntries(Object.entries(details).filter(([key]) => !Object.hasOwn(current, key)));
	if (Object.keys(missing).length > 0) {
		queueChanges([{ type: 'details', run: { id }, fillMissing: true, details: missing }]);
	}
}

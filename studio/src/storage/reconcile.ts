// Finds changes made to the team's storage outside Studio and Cloud's API, see the log-storage spec's find changes in
// storage, group files found in storage, and files moved outside Studio
import { groupBy } from '@/lib/group-by';
import type { StorageFile } from '@/storage/client';
import type { Change, CloudRuns, ListedFile } from '@/storage/cloud-runs';
import { isLogFileName, isStudioFile, isVideoFile } from '@/storage/format';
import { groupRecordings } from '@doglog/logs/groups';

export type RunRef = { id: NonNullable<ListedFile['runId']> } | { key: string };

const parentOf = (path: string) => path.split('/').slice(0, -1).join('/');
const nameOf = (path: string) => path.split('/').at(-1)!;

/** Files with the same group in separate storage folders belong to separate runs. */
export const runKey = (folder: string, group: string = folder) => `${folder}#${group}`;
/** The key of a video's own run, before it's linked to a log */
export const videoRunKey = (path: string) => `video:${path}`;

/** Whether two files have the same name and size, so one moved to the other's path */
const isSameFile = (a: { path?: string; size?: number }, b: { path?: string; size?: number }) =>
	nameOf(a.path!) === nameOf(b.path!) && a.size === b.size;

const refId = (ref: RunRef) => ('id' in ref ? `id:${ref.id}` : `key:${ref.key}`);

/**
 * The runs files at `paths` join, following the runs requirement among the logs in their folder: a log joins the run of
 * a log in Cloud it groups with, or the run its group's key names. A video joins its folder's run when the folder has
 * one, otherwise it's a run of its own. Files at `paths` that Cloud has don't count as being in their folder yet.
 */
export function groupFiles(cloud: CloudRuns, paths: readonly string[]): Map<string, RunRef> {
	const moving = new Set(paths);
	const groups = new Map<string, RunRef>();
	const folders = groupBy(paths, (path) => parentOf(path));
	for (const [folder, inFolder] of folders) {
		const cloudLogs = cloud.files.filter(
			(file) =>
				file.kind === 'log' &&
				file.path !== undefined &&
				file.runId !== undefined &&
				!moving.has(file.path) &&
				parentOf(file.path) === folder,
		);
		const newLogs = inFolder.filter((path) => !isVideoFile(nameOf(path)));
		const keys = groupRecordings([
			...cloudLogs.map((file) => nameOf(file.path!)),
			...newLogs.map((path) => nameOf(path)),
		]);
		const logRuns = new Map<string, RunRef>(cloudLogs.map((file) => [refId({ id: file.runId! }), { id: file.runId! }]));
		for (const path of newLogs) {
			const group = keys.get(nameOf(path))?.key ?? nameOf(path);
			const joined = cloudLogs.find((file) => keys.get(nameOf(file.path!))?.key === group);
			const ref: RunRef = joined ? { id: joined.runId! } : { key: runKey(folder, group) };
			groups.set(path, ref);
			logRuns.set(refId(ref), ref);
		}
		const [only, ...others] = logRuns.values();
		for (const path of inFolder.filter((other) => isVideoFile(nameOf(other)))) {
			groups.set(path, only && others.length === 0 ? only : { key: videoRunKey(path) });
		}
	}
	return groups;
}

/**
 * The changes for files that moved in storage. A file moved into a folder whose run it groups with joins that run,
 * otherwise it stays in its run, so moving a run's folder keeps the run.
 */
export function moveChanges(cloud: CloudRuns, moves: ReadonlyMap<string, string>): Change[] {
	const settled: CloudRuns = { ...cloud, files: cloud.files.filter((file) => !moves.has(file.path ?? '')) };
	const groups = groupFiles(settled, [...moves.values()]);
	return [...moves].map(([from, to]) => {
		const run = groups.get(to);
		return { type: 'move', from, to, run: run && 'id' in run ? run : undefined };
	});
}

/**
 * The changes that bring Cloud's runs in line with a complete listing of the storage that started at `listedAt`:
 * moved files, files that are missing or found again, new files, and files added through the API without a run. Videos
 * in a folder whose logs became one run join it.
 */
export function reconcile(
	listing: readonly StorageFile[],
	cloud: CloudRuns,
	listedAt: number,
	extensions: readonly string[] = [],
): Change[] {
	// A known file can still be present or move after its team removes the parser.
	const listed = new Map(listing.map((file) => [file.path, file]));
	const inCloud = new Map(cloud.files.flatMap((file) => (file.path === undefined ? [] : [[file.path, file]])));
	const gone = [...inCloud.values()].filter((file) => !listed.has(file.path!));
	const fresh = [...listed.values()].filter((file) => !isStudioFile(file.path) && !inCloud.has(file.path));

	// A file is moved when exactly one file with its name and size is gone and exactly one is new
	const moves = new Map<string, string>();
	for (const file of gone) {
		const to = fresh.filter((other) => isSameFile(file, other));
		if (to.length === 1 && gone.filter((other) => isSameFile(file, other)).length === 1) {
			moves.set(file.path!, to[0]!.path);
		}
	}
	const movedTo = new Set(moves.values());
	const added = fresh.filter(
		(file) => !movedTo.has(file.path) && (isLogFileName(file.path, extensions) || isVideoFile(file.path)),
	);
	const ungrouped = cloud.files.filter(
		(file) => file.runId === undefined && file.path !== undefined && listed.has(file.path),
	);
	const regrouped = [...added.map((file) => file.path), ...ungrouped.map((file) => file.path!)];
	// Files being moved or grouped don't count as in their old folder
	const settled: CloudRuns = {
		...cloud,
		files: cloud.files.filter((file) => !moves.has(file.path ?? '') && file.runId !== undefined),
	};
	const groups = groupFiles(settled, regrouped);

	const changes = moveChanges(cloud, moves);
	for (const file of gone) {
		if (!moves.has(file.path!) && !file.missing) {
			changes.push({ type: 'missing', path: file.path!, listedAt, fullListing: true });
		}
	}
	for (const file of cloud.files) {
		const current = listed.get(file.path ?? '');
		if (!current || (file.changedAt !== undefined && file.changedAt >= listedAt)) {
			continue;
		}
		// Robot uploads can replace a shorter copy in place without contacting Cloud.
		if (file.size !== current.size) {
			changes.push({ type: 'found', path: current.path, observation: { size: current.size, listedAt } });
		} else if (file.missing) {
			changes.push({ type: 'found', path: current.path });
		}
	}
	for (const file of added) {
		changes.push({
			type: 'add',
			kind: isVideoFile(file.path) ? 'video' : 'log',
			path: file.path,
			size: file.size,
			run: groups.get(file.path),
		});
	}
	for (const file of ungrouped) {
		changes.push({ type: 'assign', file: { id: file.id }, run: groups.get(file.path!)! });
	}

	// Videos that were runs of their own join their folder's run once its logs are one run
	const logRuns = new Set(settled.files.filter((file) => file.kind === 'log').map((file) => file.runId));
	for (const [folder, files] of groupBy(settled.files, (file) =>
		file.path === undefined ? '' : parentOf(file.path),
	)) {
		const runs = new Set(files.filter((file) => file.kind === 'log' && !file.missing).map((file) => file.runId));
		const [runId] = runs;
		if (folder === '' || runs.size !== 1 || runId === undefined) {
			continue;
		}
		for (const file of files) {
			if (file.kind === 'video' && file.runId !== runId && !logRuns.has(file.runId)) {
				changes.push({ type: 'assign', file: { id: file.id }, run: { id: runId } });
			}
		}
	}
	return changes;
}

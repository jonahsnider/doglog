// Loads the team's runs that aren't on this device from Cloud when they're needed: older runs, search results, and runs
// a link or a change in storage names. See the log-storage spec's recent runs.
import { createAtom } from '@tanstack/store';
import type { FunctionArgs, FunctionReturnType } from 'convex/server';
import { cloudClient } from '@/cloud/deployment';
import { type CloudRuns, holdRuns, recentFrom } from '@/storage/cloud-runs';
import { teamStorageStore } from '@/storage/team-storage';
import { api } from '../../../cloud/convex/_generated/api.js';

type Found = Pick<CloudRuns, 'runs' | 'files'>;

/** Matches `maxPage` in `cloud/convex/runs.ts` */
const pageSize = 200;

/** The runs with these IDs, with every file in them */
async function getRuns(ids: readonly string[]): Promise<Found> {
	const batches = [];
	for (let start = 0; start < ids.length; start += pageSize) {
		batches.push(cloudClient.query(api.runs.get, { runs: ids.slice(start, start + pageSize) }));
	}
	const found = await Promise.all(batches);
	return { runs: found.flatMap((batch) => batch?.runs ?? []), files: found.flatMap((batch) => batch?.files ?? []) };
}

/** Load the runs with these IDs onto this device */
export async function fetchRuns(ids: readonly string[]): Promise<void> {
	const teamId = teamStorageStore.get()?.teamId;
	const found = await getRuns(ids);
	if (teamId !== undefined) {
		holdRuns(teamId, found);
	}
}

/** Load the runs with files at `path`, or in it when it's a folder, onto this device */
export async function fetchRunsAt(path: string): Promise<void> {
	const teamId = teamStorageStore.get()?.teamId;
	let cursor: string | null = null;
	for (;;) {
		const args: FunctionArgs<typeof api.runs.page> = {
			from: path,
			to: `${path}/\uFFFF`,
			order: 'asc' as const,
			paginationOpts: { numItems: pageSize, cursor },
		};
		const page: FunctionReturnType<typeof api.runs.page> = await cloudClient.query(api.runs.page, args); // oxlint-disable-line no-await-in-loop
		if (!page || teamId === undefined) {
			return;
		}
		holdRuns(teamId, page);
		if (page.isDone) {
			return;
		}
		cursor = page.continueCursor;
	}
}

/** Runs before the recent ones, which the Logs page loads a page at a time */
export const olderRunsStore = createAtom({ cursor: null as string | null, done: false, loading: false });
teamStorageStore.subscribe(() => olderRunsStore.set({ cursor: null, done: false, loading: false }));

/** Load the next page of older runs onto this device, newest first */
export async function loadOlderRuns(): Promise<void> {
	const { cursor, done, loading } = olderRunsStore.get();
	const teamId = teamStorageStore.get()?.teamId;
	if (done || loading || teamId === undefined) {
		return;
	}
	olderRunsStore.set({ cursor, done, loading: true });
	try {
		const page = await cloudClient.query(api.runs.page, {
			to: recentFrom(),
			order: 'desc',
			paginationOpts: { numItems: pageSize, cursor },
		});
		if (page) {
			holdRuns(teamId, page);
		}
		olderRunsStore.set({ cursor: page?.continueCursor ?? null, done: !page || page.isDone, loading: false });
	} catch (error) {
		olderRunsStore.set({ cursor, done, loading: false });
		throw error;
	}
}

/** Load the runs with a file whose path matches `text` onto this device, so searching finds older runs too */
export async function searchRuns(text: string): Promise<void> {
	const teamId = teamStorageStore.get()?.teamId;
	const found = await cloudClient.query(api.runs.search, { text });
	if (found && teamId !== undefined) {
		holdRuns(teamId, found);
	}
}

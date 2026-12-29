// oxlint-disable max-lines -- The sync of runs and the component that runs it share its helpers
// Keeps the team's runs on this device in sync with Cloud: follows Cloud's, sends changes made on this device, saves
// changes found by listing the storage, and writes the team's API key to the storage when Cloud needs a new one. See
// the log-storage spec's Cloud keeps the runs and sync only changes, and the cloud-api spec's team API key.
import { useSelector } from '@tanstack/react-store';
import { type ConvexReactClient, useConvex, useMutation, useQuery } from 'convex/react';
import type { FunctionArgs, FunctionReturnType } from 'convex/server';
import { ConvexError } from 'convex/values';
import { useEffect, useState } from 'react';
import { uint8ArrayToBase64 } from 'uint8array-extras';
import { toastManager } from '@/components/toast';
import { teamParserExtensions } from '@/extensions/log-parsers';
import { watchExtensions } from '@/extensions/manager';
import { decodeConnection } from '@/storage/connection';
import type { TeamCodec } from '@/cloud/team-secret';
import { createStorage, permissionDenied } from '@/storage/client';
import {
	type CloudRuns,
	cachedCloudRuns,
	loadingCloudRuns,
	type SyncPosition,
	type SyncedRuns,
	cloudRunsStore,
	pendingChangesStore,
	recentFrom,
	queueChanges,
	setCloudRuns,
	useCloudRuns,
	withRuns,
} from '@/storage/cloud-runs';
import { fetchRuns } from '@/storage/cloud-runs-fetch';
import { Code } from '@astryxdesign/core/Code';
import { apiKeyPath } from '@/storage/format';
import { canReach, useListing } from '@/storage/listing';
import { reconcile } from '@/storage/reconcile';
import { api } from '../../../cloud/convex/_generated/api.js';

/** Matches `maxChanges` in `cloud/convex/runs.ts` */
const batchSize = 500;

const tables = ['runs', 'runFiles', 'runDeletions'] as const;
type Table = (typeof tables)[number];
type Page = NonNullable<FunctionReturnType<typeof api.runs.changes>>;

/** Changes read at once, matches `maxPage` in `cloud/convex/runs.ts` */
const pageSize = 200;
/** Devices that haven't caught up for longer sync everything, since Cloud forgets deletions after 30 days, see `deletionsKept` in `cloud/convex/runs.ts` */
const staleAfter = 21 * 24 * 60 * 60 * 1000;

/**
 * Changes from Cloud applied to the copy on this device. It holds recent runs and older ones it loaded, so changes to
 * other runs are left out. A file joining a run it doesn't hold is kept, and `fillRuns()` loads its run.
 */
function applyPage(state: CloudRuns, page: Pick<Page, 'runs' | 'files' | 'deletions'>): CloudRuns {
	if (page.runs.length + page.files.length + page.deletions.length === 0) {
		return state;
	}
	const runs = new Map(state.runs.map((run) => [run.id as string, run]));
	const files = new Map(state.files.map((file) => [file.id as string, file]));
	const from = recentFrom();
	for (const run of page.runs) {
		if (runs.has(run.id)) {
			runs.set(run.id, run);
		}
	}
	for (const file of page.files) {
		const recent = file.path !== undefined && file.path >= from;
		if (recent || files.has(file.id) || (file.runId !== undefined && runs.has(file.runId))) {
			files.set(file.id, file);
		}
	}
	for (const { table, id } of page.deletions) {
		(table === 'runs' ? runs : files).delete(id);
	}
	return { ...state, runs: [...runs.values()], files: [...files.values()] };
}

/** Load the runs that files on this device joined but it doesn't hold yet, ex. a run made with its first file */
async function fillRuns(): Promise<void> {
	const current = cloudRunsStore.get();
	if (!current) {
		return;
	}
	const held = new Set(current.runs.map((run) => run.id));
	const missing = new Set(current.files.flatMap((file) => (file.runId && !held.has(file.runId) ? [file.runId] : [])));
	if (missing.size > 0) {
		await fetchRuns([...missing]);
	}
}

/**
 * Read every change to `table` after `after`, or all of it without, a page at a time. Returns how far that synced,
 * `undefined` outside a team or once `signal` aborts.
 */
async function catchUp(
	convex: ConvexReactClient,
	table: Table,
	after: bigint | undefined,
	onPage: (page: Page) => void,
	signal: AbortSignal,
): Promise<bigint | undefined> {
	let cursor: string | null = null;
	for (;;) {
		const args: FunctionArgs<typeof api.runs.changes> = {
			table,
			after,
			paginationOpts: { numItems: pageSize, cursor },
			snapshot: true,
		};
		// react-doctor-disable-next-line react-doctor/async-await-in-loop -- Each page continues from the last
		const page: Page | null = await convex.query(api.runs.changes, args); // oxlint-disable-line no-await-in-loop
		if (!page || signal.aborted) {
			return undefined;
		}
		onPage(page);
		if (page.isDone) {
			return page.snapshotTs;
		}
		cursor = page.continueCursor;
	}
}

/** Save a change to the copy on this device, and how far `table` is synced */
function save(table: Table, after: bigint, change: (state: CloudRuns) => CloudRuns = (state) => state): void {
	const current = cloudRunsStore.get()!;
	setCloudRuns({ ...change(current), position: { ...current.position, [table]: after }, syncedAt: Date.now() });
}

/**
 * Follow changes to `table` after where the copy on this device is synced to. The subscription only reads what changed
 * since then, and moves on with each change. More changes than a page, ex. after a big upload, are read in pages.
 */
function follow(convex: ConvexReactClient, table: Table, signal: AbortSignal): void {
	let unsubscribe: (() => void) | undefined;
	let busy = Promise.resolve();
	const handle = async (page: Page, after: bigint) => {
		if (signal.aborted || cloudRunsStore.get()?.position[table] !== after) {
			return;
		}
		if (page.isDone) {
			if (page.last === undefined) {
				return;
			}
			save(table, page.last, (state) => applyPage(state, page));
		} else {
			const onPage = (more: Page) => save(table, after, (state) => applyPage(state, more));
			const synced = await catchUp(convex, table, after, onPage, signal);
			if (synced === undefined) {
				return;
			}
			save(table, synced);
		}
		await fillRuns();
		// Watching again moves on from the changes just saved
		watch();
	};
	const watch = () => {
		unsubscribe?.();
		const after = cloudRunsStore.get()!.position[table];
		const query = convex.watchQuery(api.runs.changes, {
			table,
			after,
			paginationOpts: { numItems: pageSize, cursor: null },
		});
		const update = () => {
			let page: Page | null | undefined;
			try {
				page = query.localQueryResult();
			} catch {
				// Cloud failed to read the changes, tried again with the next update
				return;
			}
			if (page) {
				const result = page;
				busy = busy.then(() => handle(result, after));
			}
		};
		unsubscribe = query.onUpdate(update);
		update();
	};
	watch();
	signal.addEventListener('abort', () => unsubscribe?.(), { once: true });
}

/** Read the changes since the copy on this device was synced, returning how far that is, `undefined` once aborted */
async function catchUpChanges(
	convex: ConvexReactClient,
	recent: SyncedRuns,
	signal: AbortSignal,
): Promise<SyncPosition | undefined> {
	const copy: { state: CloudRuns } = { state: recent };
	const onPage = (page: Page) => {
		copy.state = applyPage(copy.state, page);
	};
	const runs = await catchUp(convex, 'runs', recent.position.runs, onPage, signal);
	const runFiles =
		runs === undefined ? undefined : await catchUp(convex, 'runFiles', recent.position.runFiles, onPage, signal);
	const runDeletions =
		runFiles === undefined
			? undefined
			: await catchUp(convex, 'runDeletions', recent.position.runDeletions, onPage, signal);
	if (runs === undefined || runFiles === undefined || runDeletions === undefined) {
		return undefined;
	}
	const position = { runs, runFiles, runDeletions };
	setCloudRuns({ ...copy.state, position, syncedAt: Date.now() });
	return position;
}

/**
 * Sync the team's recent runs, a page at a time, returning how far that is, `undefined` once aborted. Changes from when
 * the first page was read on are followed after, so ones made while paging aren't missed.
 */
async function syncRecent(
	convex: ConvexReactClient,
	teamId: string,
	signal: AbortSignal,
): Promise<SyncPosition | undefined> {
	let state: CloudRuns = { teamId, runs: [], files: [] };
	let start: bigint | undefined;
	let cursor: string | null = null;
	for (;;) {
		const args: FunctionArgs<typeof api.runs.page> = {
			from: recentFrom(),
			order: 'asc',
			paginationOpts: { numItems: pageSize, cursor },
			snapshot: true,
		};
		// react-doctor-disable-next-line react-doctor/async-await-in-loop -- Each page continues from the last
		const page: FunctionReturnType<typeof api.runs.page> = await convex.query(api.runs.page, args); // oxlint-disable-line no-await-in-loop
		if (!page || signal.aborted) {
			return undefined;
		}
		start ??= page.snapshotTs;
		state = withRuns(state, page);
		if (page.isDone) {
			break;
		}
		cursor = page.continueCursor;
	}
	if (start === undefined) {
		return undefined;
	}
	const position = { runs: start, runFiles: start, runDeletions: start };
	setCloudRuns({ ...state, position, syncedAt: Date.now() });
	return position;
}

/**
 * Bring the copy on this device up to date with Cloud, then follow changes to it. A device without a recent copy of this
 * team's runs syncs its recent runs, and keeps showing its old copy until that's done.
 */
async function syncRuns(
	convex: ConvexReactClient,
	teamId: string,
	signal: AbortSignal,
	onCaughtUp: () => void,
): Promise<void> {
	const cached = cloudRunsStore.get();
	const recent = cached?.teamId === teamId && Date.now() - cached.syncedAt < staleAfter ? cached : undefined;
	const position = recent ? await catchUpChanges(convex, recent, signal) : await syncRecent(convex, teamId, signal);
	if (!position) {
		return;
	}
	await fillRuns();
	onCaughtUp();
	for (const table of tables) {
		follow(convex, table, signal);
	}
}

async function sha256(text: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

// Another device may have claimed the key. Retry after the pending proposal expires.
function retryKeyWrite(write: (signal: AbortSignal) => Promise<void>) {
	const controller = new AbortController();
	let retry: ReturnType<typeof setTimeout>;
	const attempt = () => {
		write(controller.signal).catch(() => {
			if (!controller.signal.aborted) {
				retry = setTimeout(attempt, 125_000);
			}
		});
	};
	attempt();
	return () => {
		controller.abort();
		clearTimeout(retry);
	};
}

export function CloudRunsSync({ teamId, codec }: { teamId: string; codec: TeamCodec }) {
	const convex = useConvex();
	const [caughtUp, setCaughtUp] = useState(false);
	const apply = useMutation(api.runs.apply);
	const pending = useSelector(pendingChangesStore);
	const stored = useQuery(api.storage.get);
	const listing = useListing();
	const cloud = useCloudRuns();
	const apiKeyNeeded = useQuery(api.apiKeys.needed);
	const propose = useMutation(api.apiKeys.propose);
	const confirm = useMutation(api.apiKeys.confirm);

	useEffect(() => {
		const controller = new AbortController();
		const load = async () => {
			await cachedCloudRuns;
			if (controller.signal.aborted) {
				return;
			}
			loadingCloudRuns.set(true);
			try {
				await syncRuns(convex, teamId, controller.signal, () => setCaughtUp(true));
			} finally {
				if (!controller.signal.aborted) {
					loadingCloudRuns.set(false);
				}
			}
		};
		void load();
		return () => {
			controller.abort();
			loadingCloudRuns.set(false);
			setCaughtUp(false);
		};
	}, [convex, teamId]);

	// One window sends the changes, oldest first. Changes for another team are dropped.
	const waiting = pending.length > 0;
	useEffect(() => {
		if (!waiting) {
			return undefined;
		}
		const controller = new AbortController();
		const send = async () => {
			for (;;) {
				const queued = pendingChangesStore.get();
				const batch = queued.slice(0, batchSize);
				if (batch.length === 0 || controller.signal.aborted) {
					return;
				}
				const changes = batch.filter((item) => item.teamId === teamId).map((item) => item.change);
				try {
					if (changes.length > 0) {
						// react-doctor-disable-next-line react-doctor/async-await-in-loop -- In order, so later changes see earlier ones
						await apply({ changes }); // oxlint-disable-line no-await-in-loop
					}
				} catch (error) {
					if (!(error instanceof ConvexError)) {
						throw error;
					}
					// Cloud refuses them every time, so they're dropped instead of holding up the rest
					toastManager.add({ type: 'error', title: 'Couldn’t save changes to runs', description: String(error.data) });
				}
				pendingChangesStore.set((current) => current.slice(batch.length));
			}
		};
		navigator.locks.request('doglog-storage-changes', { signal: controller.signal }, send).catch(() => {
			// Aborted, or Cloud couldn't be reached, which is tried again when the changes change
		});
		return () => controller.abort();
	}, [apply, teamId, waiting]);

	// Save changes made to the storage outside Studio, once this device's own changes are in Cloud
	const files = listing.data?.error === undefined ? listing.data : undefined;
	useEffect(() => {
		if (!files || !cloud || waiting || !caughtUp) {
			return undefined;
		}
		// Only recent runs are on every device, so only their files are compared, see the log-storage spec's recent runs
		const from = recentFrom();
		const recent = (path: string | undefined) => path === undefined || path >= from;
		const recentCloud = { ...cloud, files: cloud.files.filter((file) => recent(file.path)) };
		const discover = () =>
			queueChanges(
				reconcile(
					files.files.filter((file) => recent(file.path)),
					recentCloud,
					files.at,
					teamParserExtensions(),
				),
			);
		discover();
		return watchExtensions(discover);
	}, [caughtUp, cloud, files, waiting]);

	// Write a new API key to the storage when Cloud needs one, see the cloud-api spec's replace the API key
	useEffect(() => {
		if (apiKeyNeeded !== true || !stored) {
			return undefined;
		}
		return retryKeyWrite(async (signal) => {
			// The cached connection can still point to the old bucket during rotation.
			const connection = await decodeConnection(codec, stored);
			if (signal.aborted || !canReach(connection) || connection.restriction === 'read-only') {
				return;
			}
			const key = `dl_${uint8ArrayToBase64(crypto.getRandomValues(new Uint8Array(32)), { urlSafe: true })}`;
			const id = await propose({ hash: await sha256(key) });
			if (signal.aborted) {
				return;
			}
			try {
				await createStorage(connection).write(apiKeyPath, new TextEncoder().encode(`${key}\n`), 'text/plain');
			} catch (error) {
				if (!signal.aborted && permissionDenied(error)) {
					toastManager.add({
						type: 'error',
						title: 'Couldn’t save the Cloud API key',
						description: (
							<>
								Allow Studio to write <Code size="inherit">{apiKeyPath}</Code>, then reopen Studio.
							</>
						),
					});
					return;
				}
				throw error;
			}
			await confirm({ id });
		});
	}, [apiKeyNeeded, codec, confirm, stored, propose]);

	return null;
}

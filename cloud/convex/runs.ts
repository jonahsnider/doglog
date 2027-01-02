// The team's runs in its storage, see the log-storage spec. Cloud keeps which files belong to each run and what Studio
// shows about them, but never reaches the storage: Studio lists it and works out how files group into runs, and Cloud
// applies the changes Studio and the team's API key send.
import { getAuthUserId } from '@convex-dev/auth/server';
import { type PaginationResult, paginationOptsValidator } from 'convex/server';
import { ConvexError, type Infer, v } from 'convex/values';
import { type Source, track } from './analytics';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import {
	type DatabaseReader,
	internalMutation,
	internalQuery,
	mutation,
	type MutationCtx,
	query,
	type QueryCtx,
} from './_generated/server';
import { runMetadata } from '@doglog/logs/metadata';
import { getMembership } from './teams';

/** How long before a listing started a file's path must have changed for the listing to count it missing */
const listingMargin = 5 * 60 * 1000;
const maxChanges = 500;
const maxPathLength = 1024;
const maxTextLength = 200;
/** How long Cloud remembers deleted runs and files, devices that haven't synced for longer sync everything again */
const deletionsKept = 30 * 24 * 60 * 60 * 1000;

const details = v.object({
	/** When the run started, with its UTC offset, ex. `2027-03-13T16:12:04-07:00` */
	start: v.optional(v.string()),
	/** Seconds */
	duration: v.optional(v.number()),
	event: v.optional(v.string()),
	match: v.optional(v.string()),
	team: v.optional(v.number()),
	auto: v.optional(v.boolean()),
	teleop: v.optional(v.boolean()),
});

/** A run by its ID, or by the key Studio groups its files by, which makes it when there's none */
const runRef = v.union(v.object({ id: v.id('runs') }), v.object({ key: v.string() }));
/** A file by its ID, or by its path in storage */
const fileRef = v.union(v.object({ id: v.id('runFiles') }), v.object({ path: v.string() }));
const video = { camera: v.optional(v.string()), offset: v.optional(v.number()), youtube: v.optional(v.string()) };

export const change = v.union(
	/** Add a file, or update the size of one already at the path. A YouTube video has a link instead of a path. */
	v.object({
		type: v.literal('add'),
		kind: v.union(v.literal('log'), v.literal('video')),
		path: v.optional(v.string()),
		size: v.optional(v.number()),
		run: v.optional(runRef),
		details: v.optional(details),
		...video,
	}),
	v.object({ type: v.literal('update'), file: fileRef, ...video }),
	v.object({ type: v.literal('details'), run: runRef, details, fillMissing: v.optional(v.boolean()) }),
	/** A file moved in storage, optionally to another run */
	v.object({ type: v.literal('move'), from: v.string(), to: v.string(), run: v.optional(runRef) }),
	v.object({ type: v.literal('assign'), file: fileRef, run: runRef }),
	/** A complete listing that started at `listedAt` didn't have the file */
	v.object({
		type: v.literal('missing'),
		path: v.string(),
		listedAt: v.number(),
		fullListing: v.optional(v.boolean()),
	}),
	v.object({
		type: v.literal('found'),
		path: v.string(),
		observation: v.optional(v.object({ size: v.number(), listedAt: v.number() })),
	}),
	v.object({ type: v.literal('remove'), file: fileRef }),
	v.object({ type: v.literal('removeRun'), run: v.id('runs') }),
);
export type Change = Infer<typeof change>;
type RunRef = Infer<typeof runRef>;
type FileRef = Infer<typeof fileRef>;

async function getCallerTeam(ctx: QueryCtx): Promise<Id<'teams'> | null> {
	const userId = await getAuthUserId(ctx);
	const membership = userId ? await getMembership(ctx.db, userId) : null;
	return membership?.teamId ?? null;
}

function invalid(message: string): never {
	throw new ConvexError(message);
}

/** Marks a write to a run or file as a change devices sync */
const stamp = (ctx: MutationCtx) => ({ updatedAt: ctx.db.vars.commitTs });

/** Delete a file, and remember it was deleted for devices that synced it */
async function deleteFile(ctx: MutationCtx, file: Doc<'runFiles'>) {
	await ctx.db.delete('runFiles', file._id);
	await ctx.db.insert('runDeletions', { teamId: file.teamId, table: 'runFiles', id: file._id, ...stamp(ctx) });
}

/** Delete a run, and remember it was deleted for devices that synced it */
async function deleteRunDoc(ctx: MutationCtx, run: Doc<'runs'>) {
	await ctx.db.delete('runs', run._id);
	await ctx.db.insert('runDeletions', { teamId: run.teamId, table: 'runs', id: run._id, ...stamp(ctx) });
}

function checkPath(path: string): void {
	const parts = path.split('/');
	if (
		path.length === 0 ||
		path.length > maxPathLength ||
		parts.some((part) => part === '' || part === '.' || part === '..')
	) {
		invalid(`Invalid path: ${path.slice(0, 100)}`);
	}
}

function checkText(value: string | undefined, name: string): void {
	if (value !== undefined && (value.trim() === '' || value.length > maxTextLength)) {
		invalid(`Invalid ${name}.`);
	}
}

function checkNumber(value: number | undefined, name: string, { min = -Infinity, integer = false } = {}): void {
	if (value !== undefined && (!Number.isFinite(value) || value < min || (integer && !Number.isInteger(value)))) {
		invalid(`Invalid ${name}.`);
	}
}

function checkVideo({ camera, offset, youtube }: { camera?: string; offset?: number; youtube?: string }): void {
	checkText(camera, 'camera');
	checkNumber(offset, 'offset');
	if (youtube !== undefined) {
		let url: URL | undefined;
		try {
			url = new URL(youtube);
		} catch {
			// Checked below
		}
		if (youtube.length > maxPathLength || (url?.protocol !== 'https:' && url?.protocol !== 'http:')) {
			invalid('Invalid YouTube link.');
		}
	}
}

function checkDetails(value: Infer<typeof details>): void {
	if (value.start !== undefined && (value.start.length > 40 || Number.isNaN(Date.parse(value.start)))) {
		invalid('Invalid start.');
	}
	checkNumber(value.duration, 'duration', { min: 0 });
	checkText(value.event, 'event');
	checkText(value.match, 'match');
	checkNumber(value.team, 'team', { min: 1, integer: true });
}

function checkChange(item: Change): void {
	switch (item.type) {
		case 'add':
			if (item.path === undefined) {
				if (item.youtube === undefined || item.kind !== 'video' || item.run === undefined) {
					invalid('A file needs a path, or a YouTube link and a run.');
				}
			} else {
				checkPath(item.path);
			}
			checkNumber(item.size, 'size', { min: 0, integer: true });
			checkVideo(item);
			if (item.details) {
				checkDetails(item.details);
			}
			break;
		case 'found':
			checkNumber(item.observation?.size, 'size', { min: 0, integer: true });
			checkNumber(item.observation?.listedAt, 'listedAt', { min: 0 });
			break;
		case 'update':
			checkVideo(item);
			break;
		case 'details':
			checkDetails(item.details);
			break;
		case 'move':
			checkPath(item.from);
			checkPath(item.to);
			break;
		default:
			break;
	}
}

function fileAt(db: DatabaseReader, teamId: Id<'teams'>, path: string) {
	return db
		.query('runFiles')
		.withIndex('by_team_and_path', (q) => q.eq('teamId', teamId).eq('path', path))
		.first();
}

async function getFile(db: DatabaseReader, teamId: Id<'teams'>, ref: FileRef) {
	if ('path' in ref) {
		return fileAt(db, teamId, ref.path);
	}
	const file = await db.get('runFiles', ref.id);
	return file?.teamId === teamId ? file : null;
}

/** The run a reference names, made when it's a key no run has yet. `null` for an ID that isn't the team's. */
/** The run `ref` names, adding it to `created` when its key is new */
async function resolveRun(
	ctx: MutationCtx,
	teamId: Id<'teams'>,
	ref: RunRef,
	created: Set<Id<'runs'>>,
): Promise<Id<'runs'> | null> {
	if ('id' in ref) {
		const run = await ctx.db.get('runs', ref.id);
		return run?.teamId === teamId ? run._id : null;
	}
	checkText(ref.key, 'run key');
	const existing = await ctx.db
		.query('runs')
		.withIndex('by_team_and_key', (q) => q.eq('teamId', teamId).eq('key', ref.key))
		.first();
	if (existing) {
		return existing._id;
	}
	const runId = await ctx.db.insert('runs', { teamId, key: ref.key, ...stamp(ctx) });
	created.add(runId);
	return runId;
}

async function setDetails(ctx: MutationCtx, runId: Id<'runs'>, value: Infer<typeof details>, fillMissing = false) {
	const current = fillMissing ? await ctx.db.get('runs', runId) : null;
	const changes = Object.fromEntries(
		Object.entries(value).filter(([key, field]) => field !== undefined && (!current || !Object.hasOwn(current, key))),
	);
	if (Object.keys(changes).length > 0) {
		await ctx.db.patch('runs', runId, { ...changes, ...stamp(ctx) });
	}
}

const videoFields = ({ camera, offset, youtube }: { camera?: string; offset?: number; youtube?: string }) =>
	Object.fromEntries(Object.entries({ camera, offset, youtube }).filter(([, value]) => value !== undefined));

/**
 * Apply changes to a team's runs in order. Changes to files or runs that are gone do nothing. `by` is who made them, for
 * analytics: the account, or the team when no account did.
 */
export async function applyChanges(
	ctx: MutationCtx,
	teamId: Id<'teams'>,
	changes: readonly Change[],
	by: { source: Source; distinctId: Id<'users'> | Id<'teams'> },
): Promise<void> {
	if (changes.length > maxChanges) {
		invalid(`Send at most ${maxChanges} changes at once.`);
	}
	for (const item of changes) {
		checkChange(item);
	}
	const now = Date.now();
	/** Runs that may have lost their last file */
	const touched = new Set<Id<'runs'>>();
	const created = new Set<Id<'runs'>>();
	let addedVideos = 0;
	let deletedRuns = 0;
	for (const item of changes) {
		switch (item.type) {
			case 'add': {
				const runId = item.run ? await resolveRun(ctx, teamId, item.run, created) : undefined;
				const existing = item.path === undefined ? null : await fileAt(ctx.db, teamId, item.path);
				if (existing) {
					if (existing.runId !== undefined && runId && runId !== existing.runId) {
						touched.add(existing.runId);
					}
					await ctx.db.patch('runFiles', existing._id, {
						...videoFields(item),
						size: item.size,
						missing: undefined,
						changedAt: now,
						...(runId ? { runId } : {}),
						...stamp(ctx),
					});
				} else {
					addedVideos += item.kind === 'video' ? 1 : 0;
					await ctx.db.insert('runFiles', {
						teamId,
						kind: item.kind,
						...videoFields(item),
						...(item.path === undefined ? {} : { path: item.path, size: item.size }),
						...(runId ? { runId } : {}),
						changedAt: now,
						...stamp(ctx),
					});
				}
				const target = runId ?? existing?.runId;
				if (item.details && target) {
					await setDetails(ctx, target, item.details);
				}
				break;
			}
			case 'update': {
				const file = await getFile(ctx.db, teamId, item.file);
				if (file) {
					await ctx.db.patch('runFiles', file._id, { ...videoFields(item), ...stamp(ctx) });
				}
				break;
			}
			case 'details': {
				const runId = await resolveRun(ctx, teamId, item.run, created);
				if (runId) {
					await setDetails(ctx, runId, item.details, item.fillMissing);
				}
				break;
			}
			case 'move': {
				const file = await fileAt(ctx.db, teamId, item.from);
				if (!file || item.from === item.to) {
					break;
				}
				// Moving over a file replaces it
				const replaced = await fileAt(ctx.db, teamId, item.to);
				if (replaced) {
					await deleteFile(ctx, replaced);
					if (replaced.runId) {
						touched.add(replaced.runId);
					}
				}
				const runId = item.run ? await resolveRun(ctx, teamId, item.run, created) : undefined;
				if (runId && file.runId && runId !== file.runId) {
					touched.add(file.runId);
				}
				await ctx.db.patch('runFiles', file._id, {
					path: item.to,
					missing: undefined,
					changedAt: now,
					...(runId ? { runId } : {}),
					...stamp(ctx),
				});
				break;
			}
			case 'assign': {
				const file = await getFile(ctx.db, teamId, item.file);
				const runId = file ? await resolveRun(ctx, teamId, item.run, created) : null;
				if (file && runId && runId !== file.runId) {
					if (file.runId) {
						touched.add(file.runId);
					}
					await ctx.db.patch('runFiles', file._id, { runId, ...stamp(ctx) });
				}
				break;
			}
			case 'missing': {
				// Clients predating full listings only knew these formats. Keep this list fixed.
				if (
					by.source === 'studio' &&
					!item.fullListing &&
					!/\.(?:wpilog|wpilogxz|hoot|revlog)$/u.test(item.path) &&
					!/\.(?:mp4|mov|m4v|webm|mkv)$/iu.test(item.path)
				) {
					break;
				}
				const file = await fileAt(ctx.db, teamId, item.path);
				if (file && !file.missing && file.changedAt < item.listedAt - listingMargin) {
					await ctx.db.patch('runFiles', file._id, { missing: true, ...stamp(ctx) });
				}
				break;
			}
			case 'found': {
				const file = await fileAt(ctx.db, teamId, item.path);
				if (!file) {
					break;
				}
				const { observation } = item;
				if (observation && file.changedAt >= observation.listedAt) {
					break;
				}
				if (observation && observation.size !== file.size) {
					await ctx.db.patch('runFiles', file._id, {
						size: observation.size,
						changedAt: now,
						missing: undefined,
						...stamp(ctx),
					});
				} else if (file.missing) {
					await ctx.db.patch('runFiles', file._id, { missing: undefined, ...stamp(ctx) });
				}
				break;
			}
			case 'remove': {
				const file = await getFile(ctx.db, teamId, item.file);
				if (file) {
					await deleteFile(ctx, file);
					if (file.runId) {
						touched.add(file.runId);
					}
				}
				break;
			}
			case 'removeRun': {
				const run = await ctx.db.get('runs', item.run);
				if (run?.teamId === teamId) {
					await deleteRun(ctx, run);
					deletedRuns++;
				}
				break;
			}
		}
	}
	// A run without files is gone
	for (const runId of touched) {
		const file = await ctx.db
			.query('runFiles')
			.withIndex('by_run', (q) => q.eq('runId', runId))
			.first();
		const run = file ? null : await ctx.db.get('runs', runId);
		if (run) {
			await deleteRunDoc(ctx, run);
		}
	}
	if (created.size > 0) {
		await track(ctx, by.distinctId, {
			event: 'cloud:run_add',
			team_id: teamId,
			source: by.source,
			run_count: created.size,
		});
	}
	if (addedVideos > 0) {
		await track(ctx, by.distinctId, {
			event: 'cloud:video_add',
			team_id: teamId,
			source: by.source,
			video_count: addedVideos,
		});
	}
	if (deletedRuns > 0) {
		await track(ctx, by.distinctId, {
			event: 'cloud:run_delete',
			team_id: teamId,
			source: by.source,
			run_count: deletedRuns,
		});
	}
}

async function deleteRun(ctx: MutationCtx, run: Doc<'runs'>) {
	for await (const file of ctx.db.query('runFiles').withIndex('by_run', (q) => q.eq('runId', run._id))) {
		await deleteFile(ctx, file);
	}
	await deleteRunDoc(ctx, run);
}

export type ListedRun = Omit<Doc<'runs'>, '_id' | '_creationTime' | 'teamId' | 'updatedAt'> & { id: Id<'runs'> };
export type ListedFile = Omit<Doc<'runFiles'>, '_id' | '_creationTime' | 'teamId' | 'changedAt' | 'updatedAt'> & {
	id: Id<'runFiles'>;
	/** Older cached listings do not include this timestamp. */
	changedAt?: number;
};
/** A run or file that was deleted */
export interface ListedDeletion {
	table: 'runs' | 'runFiles';
	id: string;
}

const listedRun = ({ _id, _creationTime, teamId: _teamId, updatedAt: _updatedAt, ...run }: Doc<'runs'>): ListedRun => ({
	id: _id,
	...run,
});
const listedFile = ({
	_id,
	_creationTime,
	teamId: _teamId,
	changedAt: _changedAt,
	updatedAt: _updatedAt,
	...file
}: Doc<'runFiles'>): ListedFile => ({ id: _id, ...file });

/** Studio compares the listing start time with the last upload or move. */
const syncedFile = (file: Doc<'runFiles'>): ListedFile => ({ ...listedFile(file), changedAt: file.changedAt });

/** The commit timestamp a document's change resolved to */
const committed = (doc: { updatedAt?: unknown } | undefined) =>
	typeof doc?.updatedAt === 'bigint' ? doc.updatedAt : undefined;

/**
 * A page of the team's runs, files, or deletions that changed after `after`, a commit timestamp, or of all of them
 * without it, `null` outside a team. See the log-storage spec's sync only changes. Pages are in commit order, so
 * something that changes while a device pages through moves past where it's up to and shows up in a later page.
 *
 * `last` is the commit timestamp of the page's last change. `snapshotTs`, sent when asked for, is the database time
 * the page was read at, so a device that read the last page has every change up to it. It's opt-in since it stops
 * Convex from caching the result, like `Date.now()` does.
 */
export const changes = query({
	args: {
		table: v.union(v.literal('runs'), v.literal('runFiles'), v.literal('runDeletions')),
		after: v.optional(v.int64()),
		paginationOpts: paginationOptsValidator,
		snapshot: v.optional(v.boolean()),
	},
	handler: async (ctx, { table, after, paginationOpts, snapshot }) => {
		const teamId = await getCallerTeam(ctx);
		if (!teamId) {
			return null;
		}
		const empty = { runs: [] as ListedRun[], files: [] as ListedFile[], deletions: [] as ListedDeletion[] };
		const snapshotTs = snapshot ? ctx.meta.getSnapshotTs() : undefined;
		const position = <T extends { updatedAt?: unknown }>(result: PaginationResult<T>) => ({
			isDone: result.isDone,
			continueCursor: result.continueCursor,
			last: committed(result.page.at(-1)),
			snapshotTs,
		});
		if (table === 'runs') {
			const result = await ctx.db
				.query('runs')
				.withIndex('by_team_and_updatedAt', (q) =>
					after === undefined ? q.eq('teamId', teamId) : q.eq('teamId', teamId).gt('updatedAt', after),
				)
				.paginate(paginationOpts);
			return { ...empty, runs: result.page.map(listedRun), ...position(result) };
		}
		if (table === 'runFiles') {
			const result = await ctx.db
				.query('runFiles')
				.withIndex('by_team_and_updatedAt', (q) =>
					after === undefined ? q.eq('teamId', teamId) : q.eq('teamId', teamId).gt('updatedAt', after),
				)
				.paginate(paginationOpts);
			return { ...empty, files: result.page.map(syncedFile), ...position(result) };
		}
		const result = await ctx.db
			.query('runDeletions')
			.withIndex('by_team_and_updatedAt', (q) =>
				after === undefined ? q.eq('teamId', teamId) : q.eq('teamId', teamId).gt('updatedAt', after),
			)
			.paginate(paginationOpts);
		const deletions = result.page.map(({ table: deleted, id }): ListedDeletion => ({ table: deleted, id }));
		return { ...empty, deletions, ...position(result) };
	},
});

/** Most runs or files a page or search reads at once */
const maxPage = 200;

/** The runs with every file in them, and the files in `files` that aren't in a run, for devices that hold whole runs */
async function wholeRuns(
	db: DatabaseReader,
	teamId: Id<'teams'>,
	runIds: Iterable<Id<'runs'>>,
	files: Doc<'runFiles'>[],
) {
	const runs = await Promise.all([...new Set(runIds)].map((id) => db.get('runs', id)));
	const ours = runs.filter((run): run is Doc<'runs'> => run?.teamId === teamId);
	const inRuns = await Promise.all(
		ours.map((run) =>
			db
				.query('runFiles')
				.withIndex('by_run', (q) => q.eq('runId', run._id))
				.collect(),
		),
	);
	return {
		runs: ours.map(listedRun),
		files: [...files.filter((file) => file.runId === undefined), ...inRuns.flat()].map(syncedFile),
	};
}

const runIdsOf = (files: Doc<'runFiles'>[]) => files.flatMap((file) => (file.runId === undefined ? [] : [file.runId]));

/**
 * A page of the team's files with paths from `from` up to `to`, as whole runs, `null` outside a team. Devices use it to
 * sync the runs in recent seasons' folders, and to load others when they're needed. See the log-storage spec's recent
 * runs. Files without a path, ex. YouTube videos, sort before every path. `snapshotTs` is as in `changes`.
 */
export const page = query({
	args: {
		from: v.optional(v.string()),
		to: v.optional(v.string()),
		order: v.union(v.literal('asc'), v.literal('desc')),
		paginationOpts: paginationOptsValidator,
		snapshot: v.optional(v.boolean()),
	},
	handler: async (ctx, { from, to, order, paginationOpts, snapshot }) => {
		const teamId = await getCallerTeam(ctx);
		if (!teamId) {
			return null;
		}
		const snapshotTs = snapshot ? ctx.meta.getSnapshotTs() : undefined;
		const result = await ctx.db
			.query('runFiles')
			.withIndex('by_team_and_path', (q) => {
				const team = q.eq('teamId', teamId);
				if (from === undefined) {
					return to === undefined ? team : team.lt('path', to);
				}
				return to === undefined ? team.gte('path', from) : team.gte('path', from).lt('path', to);
			})
			.order(order)
			.paginate({ ...paginationOpts, numItems: Math.min(paginationOpts.numItems, maxPage) });
		return {
			...(await wholeRuns(ctx.db, teamId, runIdsOf(result.page), result.page)),
			isDone: result.isDone,
			continueCursor: result.continueCursor,
			snapshotTs,
		};
	},
});

/** The team's runs with these IDs, with every file in them, `null` outside a team. IDs of no run are left out. */
export const get = query({
	args: { runs: v.array(v.string()) },
	handler: async (ctx, { runs }) => {
		const teamId = await getCallerTeam(ctx);
		if (runs.length > maxPage) {
			invalid(`Ask for at most ${maxPage} runs at once.`);
		}
		// Links name runs, so an ID can be anything
		const ids = runs.flatMap((id) => ctx.db.normalizeId('runs', id) ?? []);
		return teamId ? wholeRuns(ctx.db, teamId, ids, []) : null;
	},
});

/** The team's runs with a file whose path matches `text`, with every file in them, `null` outside a team */
export const search = query({
	args: { text: v.string() },
	handler: async (ctx, { text }) => {
		const teamId = await getCallerTeam(ctx);
		if (!teamId) {
			return null;
		}
		const files = await ctx.db
			.query('runFiles')
			.withSearchIndex('search_path', (q) => q.search('path', text).eq('teamId', teamId))
			.take(50);
		return wholeRuns(ctx.db, teamId, runIdsOf(files), files);
	},
});

/** Forget deletions older than `deletionsKept`, a batch at a time */
export const forgetDeletions = internalMutation({
	args: {},
	handler: async (ctx) => {
		const old = await ctx.db
			.query('runDeletions')
			.withIndex('by_creation_time', (q) => q.lt('_creationTime', Date.now() - deletionsKept))
			.take(1000);
		for (const deletion of old) {
			await ctx.db.delete('runDeletions', deletion._id);
		}
		if (old.length === 1000) {
			await ctx.scheduler.runAfter(0, internal.runs.forgetDeletions, {});
		}
	},
});

/** Change the team's runs, see `change`. Every member can. */
export const apply = mutation({
	args: { changes: v.array(change) },
	handler: async (ctx, { changes }) => {
		const userId = await getAuthUserId(ctx);
		const membership = userId ? await getMembership(ctx.db, userId) : null;
		if (!membership) {
			throw new ConvexError('You’re not on a team.');
		}
		await applyChanges(ctx, membership.teamId, changes, { source: 'studio', distinctId: membership.userId });
	},
});

/** Most files the API lists at once */
export const maxListed = 500;

/**
 * A page of the team's files in path order, with the runs they're in, for the API. `nextCursor` continues it, `null`
 * once it's done. A run whose files span pages is in each of them.
 */
export const listForTeam = internalQuery({
	args: { teamId: v.id('teams'), cursor: v.union(v.string(), v.null()), limit: v.number() },
	handler: async (ctx, { teamId, cursor, limit }) => {
		const page = ctx.db
			.query('runFiles')
			.withIndex('by_team_and_path', (q) => q.eq('teamId', teamId))
			.paginate({ cursor, numItems: Math.min(limit, maxListed) });
		// Cursors come from the API's callers, so one that isn't from a page is their mistake
		const result = await page.catch(() => invalid('Invalid cursor, use `nextCursor` from the previous page.'));
		const runIds = [...new Set(result.page.flatMap((file) => (file.runId === undefined ? [] : [file.runId])))];
		const runs = await Promise.all(runIds.map((id) => ctx.db.get('runs', id)));
		return {
			runs: runs.flatMap((run) => (run ? [listedRun(run)] : [])),
			files: result.page.map(listedFile),
			nextCursor: result.isDone ? null : result.continueCursor,
		};
	},
});

/** `apply` for an agent or the API. `userId` is the account an agent acts as, without one for a team connection. */
export const applyForTeam = internalMutation({
	args: {
		teamId: v.id('teams'),
		changes: v.array(change),
		source: v.union(v.literal('agent'), v.literal('api')),
		userId: v.optional(v.id('users')),
	},
	handler: (ctx, { teamId, changes, source, userId }) =>
		applyChanges(ctx, teamId, changes, { source, distinctId: userId ?? teamId }),
});

/** Delete a team's runs, when the team is deleted */
export async function deleteTeamRuns(ctx: MutationCtx, teamId: Id<'teams'>) {
	for await (const run of ctx.db.query('runs').withIndex('by_team', (q) => q.eq('teamId', teamId))) {
		await ctx.db.delete('runs', run._id);
	}
	for await (const file of ctx.db.query('runFiles').withIndex('by_team_and_path', (q) => q.eq('teamId', teamId))) {
		await ctx.db.delete('runFiles', file._id);
	}
	for await (const deletion of ctx.db
		.query('runDeletions')
		.withIndex('by_team_and_updatedAt', (q) => q.eq('teamId', teamId))) {
		await ctx.db.delete('runDeletions', deletion._id);
	}
}

const agentRunKinds = ['qualification', 'elimination', 'practice', 'other'] as const;

/** A run as the hosted MCP server shows it, with its files and what Studio's runs table shows about it */
async function agentRun(db: DatabaseReader, run: Doc<'runs'>) {
	const files = await db
		.query('runFiles')
		.withIndex('by_run', (q) => q.eq('runId', run._id))
		.collect();
	const logs = files.filter((file) => file.kind === 'log');
	const metadata = runMetadata(
		run,
		logs.flatMap((file) => file.path?.split('/').at(-1) ?? []),
	);
	return {
		...listedRun(run),
		...metadata,
		missingDetails: logs.length > 0 && (run.start === undefined || metadata.duration === undefined) ? true : undefined,
		files: files.map(listedFile),
	};
}

export type AgentRun = Awaited<ReturnType<typeof agentRun>>;

const agentFilters = {
	event: v.optional(v.string()),
	kind: v.optional(v.union(...agentRunKinds.map((kind) => v.literal(kind)))),
	withVideo: v.optional(v.boolean()),
	missingFiles: v.optional(v.boolean()),
	missingDetails: v.optional(v.boolean()),
};

function matchesFilters(run: AgentRun, filters: Infer<ReturnType<typeof v.object<typeof agentFilters>>>) {
	return (
		(filters.event === undefined || run.event?.toUpperCase() === filters.event.toUpperCase()) &&
		(filters.kind === undefined || run.kind === filters.kind) &&
		(filters.withVideo === undefined || filters.withVideo === run.files.some((file) => file.kind === 'video')) &&
		(filters.missingFiles === undefined || filters.missingFiles === run.files.some((file) => file.missing)) &&
		(filters.missingDetails === undefined || filters.missingDetails === (run.missingDetails === true))
	);
}

/**
 * The team's runs for the hosted MCP server, newest first. With `search`, the runs with a file whose path matches it,
 * otherwise a page of runs, which may hold fewer than `limit` once filtered.
 */
export const agentList = internalQuery({
	args: {
		teamId: v.id('teams'),
		search: v.optional(v.string()),
		...agentFilters,
		cursor: v.union(v.string(), v.null()),
		limit: v.number(),
	},
	handler: async (ctx, { teamId, search, cursor, limit, ...filters }) => {
		let runs: Doc<'runs'>[];
		let nextCursor: string | null = null;
		if (search === undefined) {
			const page = await ctx.db
				.query('runs')
				.withIndex('by_team', (q) => q.eq('teamId', teamId))
				.order('desc')
				.paginate({ cursor, numItems: Math.min(limit, maxPage) })
				.catch(() => invalid('Invalid cursor, use `nextCursor` from the previous page.'));
			runs = page.page;
			nextCursor = page.isDone ? null : page.continueCursor;
		} else {
			const files = await ctx.db
				.query('runFiles')
				.withSearchIndex('search_path', (q) => q.search('path', search).eq('teamId', teamId))
				.take(maxPage);
			const found = await Promise.all([...new Set(runIdsOf(files))].map((id) => ctx.db.get('runs', id)));
			runs = found.filter((run): run is Doc<'runs'> => run?.teamId === teamId);
		}
		const described = await Promise.all(runs.map((run) => agentRun(ctx.db, run)));
		return {
			runs: described
				.filter((run) => matchesFilters(run, filters))
				.toSorted((a, b) => (b.start ? Date.parse(b.start) : -Infinity) - (a.start ? Date.parse(a.start) : -Infinity)),
			nextCursor,
		};
	},
});

function teamRun(db: DatabaseReader, teamId: Id<'teams'>, runId: string) {
	const id = db.normalizeId('runs', runId);
	return id ? db.get('runs', id).then((run) => (run?.teamId === teamId ? run : null)) : null;
}

/** One of the team's runs, throwing a message for the agent when it isn't */
export const agentGet = internalQuery({
	args: { teamId: v.id('teams'), runId: v.string() },
	handler: async (ctx, { teamId, runId }) => {
		const run = await teamRun(ctx.db, teamId, runId);
		return run ? agentRun(ctx.db, run) : invalid(`The team has no run \`${runId}\`, see \`run_list\`.`);
	},
});

/** One of the team's files, throwing a message for the agent when it isn't */
export const agentFile = internalQuery({
	args: { teamId: v.id('teams'), fileId: v.string() },
	handler: async (ctx, { teamId, fileId }) => {
		const id = ctx.db.normalizeId('runFiles', fileId);
		const file = id && (await ctx.db.get('runFiles', id));
		return file?.teamId === teamId
			? listedFile(file)
			: invalid(`The team has no file \`${fileId}\`, see \`file_list\`.`);
	},
});

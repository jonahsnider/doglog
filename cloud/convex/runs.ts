// The team's runs in its storage, see the log-storage spec. Cloud keeps which files belong to each run and what Studio
// shows about them, but never reaches the storage: Studio lists it and works out how files group into runs, and Cloud
// applies the changes Studio and the team's API key send.
import { getAuthUserId } from '@convex-dev/auth/server';
import { ConvexError, type Infer, v } from 'convex/values';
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
import { getMembership } from './teams';

/** How long before a listing started a file's path must have changed for the listing to count it missing */
const listingMargin = 5 * 60 * 1000;
const maxChanges = 500;
const maxPathLength = 1024;
const maxTextLength = 200;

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
	v.object({ type: v.literal('details'), run: runRef, details }),
	/** A file moved in storage, optionally to another run */
	v.object({ type: v.literal('move'), from: v.string(), to: v.string(), run: v.optional(runRef) }),
	v.object({ type: v.literal('assign'), file: fileRef, run: runRef }),
	/** A complete listing that started at `listedAt` didn't have the file */
	v.object({ type: v.literal('missing'), path: v.string(), listedAt: v.number() }),
	v.object({ type: v.literal('found'), path: v.string() }),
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
async function resolveRun(ctx: MutationCtx, teamId: Id<'teams'>, ref: RunRef): Promise<Id<'runs'> | null> {
	if ('id' in ref) {
		const run = await ctx.db.get('runs', ref.id);
		return run?.teamId === teamId ? run._id : null;
	}
	checkText(ref.key, 'run key');
	const existing = await ctx.db
		.query('runs')
		.withIndex('by_team_and_key', (q) => q.eq('teamId', teamId).eq('key', ref.key))
		.first();
	return existing?._id ?? ctx.db.insert('runs', { teamId, key: ref.key });
}

async function setDetails(ctx: MutationCtx, runId: Id<'runs'>, value: Infer<typeof details>) {
	const changes = Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined));
	if (Object.keys(changes).length > 0) {
		await ctx.db.patch('runs', runId, changes);
	}
}

const videoFields = ({ camera, offset, youtube }: { camera?: string; offset?: number; youtube?: string }) =>
	Object.fromEntries(Object.entries({ camera, offset, youtube }).filter(([, value]) => value !== undefined));

/** Apply changes to a team's runs in order. Changes to files or runs that are gone do nothing. */
export async function applyChanges(ctx: MutationCtx, teamId: Id<'teams'>, changes: readonly Change[]): Promise<void> {
	if (changes.length > maxChanges) {
		invalid(`Send at most ${maxChanges} changes at once.`);
	}
	for (const item of changes) {
		checkChange(item);
	}
	const now = Date.now();
	/** Runs that may have lost their last file */
	const touched = new Set<Id<'runs'>>();
	for (const item of changes) {
		switch (item.type) {
			case 'add': {
				const runId = item.run ? await resolveRun(ctx, teamId, item.run) : undefined;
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
					});
				} else {
					await ctx.db.insert('runFiles', {
						teamId,
						kind: item.kind,
						...videoFields(item),
						...(item.path === undefined ? {} : { path: item.path, size: item.size }),
						...(runId ? { runId } : {}),
						changedAt: now,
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
					await ctx.db.patch('runFiles', file._id, videoFields(item));
				}
				break;
			}
			case 'details': {
				const runId = await resolveRun(ctx, teamId, item.run);
				if (runId) {
					await setDetails(ctx, runId, item.details);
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
					await ctx.db.delete('runFiles', replaced._id);
					if (replaced.runId) {
						touched.add(replaced.runId);
					}
				}
				const runId = item.run ? await resolveRun(ctx, teamId, item.run) : undefined;
				if (runId && file.runId && runId !== file.runId) {
					touched.add(file.runId);
				}
				await ctx.db.patch('runFiles', file._id, {
					path: item.to,
					missing: undefined,
					changedAt: now,
					...(runId ? { runId } : {}),
				});
				break;
			}
			case 'assign': {
				const file = await getFile(ctx.db, teamId, item.file);
				const runId = file ? await resolveRun(ctx, teamId, item.run) : null;
				if (file && runId && runId !== file.runId) {
					if (file.runId) {
						touched.add(file.runId);
					}
					await ctx.db.patch('runFiles', file._id, { runId });
				}
				break;
			}
			case 'missing': {
				const file = await fileAt(ctx.db, teamId, item.path);
				if (file && !file.missing && file.changedAt < item.listedAt - listingMargin) {
					await ctx.db.patch('runFiles', file._id, { missing: true });
				}
				break;
			}
			case 'found': {
				const file = await fileAt(ctx.db, teamId, item.path);
				if (file?.missing) {
					await ctx.db.patch('runFiles', file._id, { missing: undefined });
				}
				break;
			}
			case 'remove': {
				const file = await getFile(ctx.db, teamId, item.file);
				if (file) {
					await ctx.db.delete('runFiles', file._id);
					if (file.runId) {
						touched.add(file.runId);
					}
				}
				break;
			}
			case 'removeRun': {
				const run = await ctx.db.get('runs', item.run);
				if (run?.teamId === teamId) {
					await deleteRun(ctx, run._id);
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
		if (!file && (await ctx.db.get('runs', runId))) {
			await ctx.db.delete('runs', runId);
		}
	}
}

async function deleteRun(ctx: MutationCtx, runId: Id<'runs'>) {
	for await (const file of ctx.db.query('runFiles').withIndex('by_run', (q) => q.eq('runId', runId))) {
		await ctx.db.delete('runFiles', file._id);
	}
	await ctx.db.delete('runs', runId);
}

export type ListedRun = Omit<Doc<'runs'>, '_id' | '_creationTime' | 'teamId'> & { id: Id<'runs'> };
export type ListedFile = Omit<Doc<'runFiles'>, '_id' | '_creationTime' | 'teamId' | 'changedAt'> & {
	id: Id<'runFiles'>;
};

/** Every run and file of a team */
export async function listRuns(db: DatabaseReader, teamId: Id<'teams'>) {
	const [runs, files] = await Promise.all([
		db
			.query('runs')
			.withIndex('by_team', (q) => q.eq('teamId', teamId))
			.collect(),
		db
			.query('runFiles')
			.withIndex('by_team_and_path', (q) => q.eq('teamId', teamId))
			.collect(),
	]);
	return {
		runs: runs.map(({ _id, _creationTime, teamId: _teamId, ...run }): ListedRun => ({ id: _id, ...run })),
		files: files.map(({ _id, _creationTime, teamId: _teamId, changedAt: _changedAt, ...file }): ListedFile => ({
			id: _id,
			...file,
		})),
	};
}

/** The team's runs and their files, `null` outside a team */
export const list = query({
	args: {},
	handler: async (ctx) => {
		const teamId = await getCallerTeam(ctx);
		return teamId ? listRuns(ctx.db, teamId) : null;
	},
});

/** Change the team's runs, see `change`. Every member can. */
export const apply = mutation({
	args: { changes: v.array(change) },
	handler: async (ctx, { changes }) => {
		const teamId = await getCallerTeam(ctx);
		if (!teamId) {
			throw new ConvexError('You’re not on a team.');
		}
		await applyChanges(ctx, teamId, changes);
	},
});

export const listForTeam = internalQuery({
	args: { teamId: v.id('teams') },
	handler: (ctx, { teamId }) => listRuns(ctx.db, teamId),
});

export const applyForTeam = internalMutation({
	args: { teamId: v.id('teams'), changes: v.array(change) },
	handler: (ctx, { teamId, changes }) => applyChanges(ctx, teamId, changes),
});

/** Delete a team's runs, when the team is deleted */
export async function deleteTeamRuns(ctx: MutationCtx, teamId: Id<'teams'>) {
	for await (const run of ctx.db.query('runs').withIndex('by_team', (q) => q.eq('teamId', teamId))) {
		await ctx.db.delete('runs', run._id);
	}
	for await (const file of ctx.db.query('runFiles').withIndex('by_team_and_path', (q) => q.eq('teamId', teamId))) {
		await ctx.db.delete('runFiles', file._id);
	}
}

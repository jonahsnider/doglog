// Robot projects shared with a team, see the cloud-robot-projects spec. Cloud keeps each project's config and the paths
// and hashes of its models, which are in the team's storage. Cloud can't read them with end-to-end encryption, so Studio
// matches robot names and picks storage folders.
import { getAuthUserId } from '@convex-dev/auth/server';
import { ConvexError, v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { type DatabaseReader, mutation, type MutationCtx, query, type QueryCtx } from './_generated/server';
import { checkUpload } from './cloudDashboards';
import { getMembership } from './teams';

// Leaves room under Convex's 1 MiB document limit
export const maxProjectLength = 900_000;

async function getCallerTeamId(ctx: QueryCtx) {
	const userId = await getAuthUserId(ctx);
	return userId ? ((await getMembership(ctx.db, userId))?.teamId ?? null) : null;
}

function getProject(db: DatabaseReader, teamId: Id<'teams'>, projectId: string) {
	return db
		.query('robotProjects')
		.withIndex('by_team_and_project', (q) => q.eq('teamId', teamId).eq('projectId', projectId))
		.unique();
}

/** Whether a project is encrypted exactly when the team uses end-to-end encryption, and fits in a document */
function checkProject(team: Doc<'teams'>, iv: ArrayBuffer | undefined, data: ArrayBuffer) {
	const encrypted = team.secretCheck !== undefined;
	if (
		data.byteLength === 0 ||
		data.byteLength > maxProjectLength ||
		(iv === undefined ? encrypted : !encrypted || iv.byteLength !== 12)
	) {
		throw new ConvexError('Invalid robot project.');
	}
}

/** The team's projects and their revisions, without their configs, so a save doesn't send every config to everyone */
export const list = query({
	args: {},
	handler: async (ctx) => {
		const teamId = await getCallerTeamId(ctx);
		if (!teamId) {
			return null;
		}
		const projects = await ctx.db
			.query('robotProjects')
			.withIndex('by_team_and_project', (q) => q.eq('teamId', teamId))
			.collect();
		return projects.map(({ projectId, revision }) => ({ projectId, revision }));
	},
});

export const get = query({
	args: { projectId: v.string() },
	handler: async (ctx, { projectId }) => {
		const teamId = await getCallerTeamId(ctx);
		const project = teamId ? await getProject(ctx.db, teamId, projectId) : null;
		return project && { revision: project.revision, iv: project.iv ?? null, data: project.data };
	},
});

/**
 * Share a project or replace one, returning its new revision. `revision` is the one the edit was made over, `null` for a
 * new project, and the save is refused when someone saved since.
 */
export const save = mutation({
	args: {
		membershipId: v.id('memberships'),
		epoch: v.number(),
		projectId: v.string(),
		revision: v.union(v.number(), v.null()),
		iv: v.optional(v.bytes()),
		data: v.bytes(),
	},
	handler: async (ctx, { membershipId, epoch, projectId, revision, iv, data }) => {
		if (!/^[0-9A-Za-z]{16}$/u.test(projectId)) {
			throw new ConvexError('Invalid robot project.');
		}
		const { team } = await checkUpload(ctx, membershipId, epoch);
		checkProject(team, iv, data);
		const existing = await getProject(ctx.db, team._id, projectId);
		if ((existing?.revision ?? null) !== revision) {
			throw new ConvexError(
				existing ? 'Someone saved this robot project since.' : 'This robot project was removed from Cloud.',
			);
		}
		const next = (revision ?? 0) + 1;
		if (existing) {
			await ctx.db.replace('robotProjects', existing._id, { teamId: team._id, projectId, revision: next, iv, data });
		} else {
			await ctx.db.insert('robotProjects', { teamId: team._id, projectId, revision: next, iv, data });
		}
		return next;
	},
});

export const remove = mutation({
	args: { projectId: v.string() },
	handler: async (ctx, { projectId }) => {
		const teamId = await getCallerTeamId(ctx);
		const project = teamId ? await getProject(ctx.db, teamId, projectId) : null;
		if (project) {
			await ctx.db.delete('robotProjects', project._id);
		}
	},
});

/**
 * Replace each of the team's projects with a copy encoded another way, ex. encrypted with a new team secret.
 * `replacements` must cover every project at its latest revision, so no save is lost.
 */
export async function replaceTeamRobotProjects(
	ctx: MutationCtx,
	team: Doc<'teams'>,
	replacements: { projectId: string; revision: number; iv?: ArrayBuffer; data: ArrayBuffer }[],
) {
	const projects = await ctx.db
		.query('robotProjects')
		.withIndex('by_team_and_project', (q) => q.eq('teamId', team._id))
		.collect();
	const byId = new Map(replacements.map((replacement) => [replacement.projectId, replacement]));
	if (
		byId.size !== projects.length ||
		projects.some(({ projectId, revision }) => byId.get(projectId)?.revision !== revision)
	) {
		throw new ConvexError('Your team’s robot projects changed. Try again.');
	}
	for (const project of projects) {
		const { iv, data } = byId.get(project.projectId)!;
		checkProject(team, iv, data);
		await ctx.db.patch('robotProjects', project._id, { revision: project.revision + 1, iv, data });
	}
}

export async function deleteTeamRobotProjects(ctx: MutationCtx, teamId: Id<'teams'>) {
	const projects = ctx.db.query('robotProjects').withIndex('by_team_and_project', (q) => q.eq('teamId', teamId));
	for await (const project of projects) {
		await ctx.db.delete('robotProjects', project._id);
	}
}

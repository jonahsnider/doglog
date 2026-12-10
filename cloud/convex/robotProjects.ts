// Robot projects shared with a team, see the cloud-robot-projects spec. Cloud keeps each project's config and the paths
// and hashes of its models, which are in the team's storage. Cloud can't read them with end-to-end encryption, so Studio
// matches robot names and picks storage folders.
import { getAuthUserId } from '@convex-dev/auth/server';
import { ConvexError, v } from 'convex/values';
import { type ParseError, parse as parseJsonc, printParseErrorCode } from 'jsonc-parser';
import * as z from 'zod';
import { projectSchema } from '../../studio/src/three/project-schema.ts';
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
import { checkUpload } from './cloudDashboards';
import { getMembership } from './teams';

const decoder = new TextDecoder();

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

/** What Cloud keeps of a project without end-to-end encryption, see `cloudProjectDataSchema` in Studio */
const projectData = z.object({
	folder: z.string(),
	file: z.string(),
	config: z.string(),
	models: z.array(z.object({ path: z.string(), size: z.number(), sha256: z.string() })),
});

function readProject(project: Doc<'robotProjects'>) {
	if (project.iv !== undefined) {
		throw new ConvexError("The team's robot projects are end-to-end encrypted.");
	}
	return projectData.parse(JSON.parse(decoder.decode(project.data)));
}

/** The names of a config's robots, `[]` when it isn't a project */
function robotNames(config: string): string[] {
	const json: unknown = parseJsonc(config, [], { allowTrailingComma: true });
	const parsed = z.object({ robots: z.array(z.object({ name: z.string() })) }).safeParse(json);
	return parsed.success ? parsed.data.robots.map(({ name }) => name) : [];
}

async function teamProject(db: DatabaseReader, teamId: Id<'teams'>, projectId: string) {
	const project = await getProject(db, teamId, projectId);
	if (!project) {
		throw new ConvexError(`The team has no Cloud robot project \`${projectId}\`, see \`robot_list\`.`);
	}
	return project;
}

/** The team's Cloud robot projects for the hosted MCP server, see `mcp.ts` */
export const agentList = internalQuery({
	args: { teamId: v.id('teams') },
	handler: async (ctx, { teamId }) => {
		const projects = await ctx.db
			.query('robotProjects')
			.withIndex('by_team_and_project', (q) => q.eq('teamId', teamId))
			.collect();
		return projects.map((project) => {
			const { folder, config, models } = readProject(project);
			return { projectId: project.projectId, robots: robotNames(config), folder, models: models.length };
		});
	},
});

export const agentGet = internalQuery({
	args: { teamId: v.id('teams'), projectId: v.string() },
	handler: async (ctx, { teamId, projectId }) => {
		const { folder, file, config, models } = readProject(await teamProject(ctx.db, teamId, projectId));
		return { projectId, folder, file, config, models: models.map(({ path, size }) => ({ path, size })) };
	},
});

/** Replace a project's config, which must be a valid project with robot names no other project uses */
export const agentUpdate = internalMutation({
	args: { teamId: v.id('teams'), projectId: v.string(), config: v.string() },
	handler: async (ctx, { teamId, projectId, config }) => {
		const project = await teamProject(ctx.db, teamId, projectId);
		const errors: ParseError[] = [];
		const json: unknown = parseJsonc(config, errors, { allowTrailingComma: true });
		if (errors.length > 0) {
			throw new ConvexError(
				`The config isn't valid JSON: ${printParseErrorCode(errors[0]!.error)} at offset ${errors[0]!.offset}.`,
			);
		}
		const valid = projectSchema.safeParse(json);
		if (!valid.success) {
			throw new ConvexError(`The config isn't a valid robot project:\n${z.prettifyError(valid.error)}`);
		}
		const names = new Set(valid.data.robots.map(({ name }) => name));
		const others = await ctx.db
			.query('robotProjects')
			.withIndex('by_team_and_project', (q) => q.eq('teamId', teamId))
			.collect();
		for (const other of others) {
			const taken =
				other.projectId === projectId
					? undefined
					: robotNames(readProject(other).config).find((name) => names.has(name));
			if (taken !== undefined) {
				throw new ConvexError(
					`Another Cloud robot project, \`${other.projectId}\`, already has a robot named ${taken}.`,
				);
			}
		}
		const data = new TextEncoder().encode(JSON.stringify({ ...readProject(project), config }));
		if (data.byteLength > maxProjectLength) {
			throw new ConvexError('The config is too big for Cloud.');
		}
		await ctx.db.patch('robotProjects', project._id, { revision: project.revision + 1, data: data.buffer });
	},
});

/** Remove a project from Cloud, leaving its models in the team's storage, since Cloud doesn't reach the storage */
export const agentDelete = internalMutation({
	args: { teamId: v.id('teams'), projectId: v.string() },
	handler: async (ctx, { teamId, projectId }) => {
		await ctx.db.delete('robotProjects', (await teamProject(ctx.db, teamId, projectId))._id);
	},
});

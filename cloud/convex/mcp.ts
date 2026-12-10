// Cloud's hosted MCP server, see the cloud-mcp spec. The MCP component handles OAuth and the protocol, and `agents.ts`
// decides who connections act as. Tools take Zod schemas, like Studio's agent commands, and check the connection on
// each call. Cloud dashboard commands run in the dashboard sync Worker, see `cloud/worker/agent`. Only imports what
// doesn't import `agents.ts`, which builds on this.
import { callToolResult, type McpUser, McpServer, type ToolAnnotations, type ToolCtx, tool } from '@convex-dev/mcp';
import { AwsClient } from 'aws4fetch';
import { ConvexError } from 'convex/values';
import * as z from 'zod';
import { type DashboardCommandName, dashboardCommands } from '../worker/agent/commands';
import { components, internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { env } from './_generated/server';
import { callDashboardSync } from './dashboardSync';
import type { Change } from './runs';

type Actor = { teamId: Id<'teams'>; teamName: string; kind: 'member' | 'team'; epoch: number; encrypted: boolean };

/** How long a download link works, see the spec's download links */
const linkLifetime = 60 * 60;

const instructions = `DogLog Cloud keeps an FRC team's runs, Cloud dashboards, and Cloud robot projects for DogLog Studio. A run's files, robot logs and match videos, stay in the team's own storage. These tools act as the member who connected you, or as the team if an admin connected you that way. You can't manage the team, ex. its members or storage.

Each dashboard's layout is a tree: a split puts its children side by side (\`row\`) or stacks them (\`column\`), and each leaf is a pane. A pane shows one widget, or nothing. A widget's bindings are the entries it shows, bound by entry name. \`dashboard_get\` returns the IDs other commands take. Every member sees changes to Cloud dashboards right away in Studio.

Tools never return log values. To analyze a run, get its log's download link with \`file_get\` and read the log with the wpilog-parser library (and its skill, if you have it). Anyone with a link can download the file for an hour, so share links only with the user.

When the team uses end-to-end encryption, only run and file tools are listed and there are no download links. Use Studio's own agent access (\`doglog mcp\` on desktop, or WebMCP in the web app) for dashboards then.`;

/** Tools that need Cloud to read what end-to-end encryption hides */
const readsEncrypted = new Set<string>([
	...Object.keys(dashboardCommands),
	'robot_list',
	'robot_get',
	'robot_update',
	'robot_delete',
]);

function actorOf(ctx: ToolCtx, user: McpUser): Promise<Actor> {
	return ctx.runQuery(internal.agents.actor, { principal: user.userId });
}

const readOnly: ToolAnnotations = { readOnlyHint: true, openWorldHint: false };
const edits: ToolAnnotations = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const removes: ToolAnnotations = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };

/**
 * A tool's result with only what `output` lists, as structured content and as the same JSON in text. Tools without an
 * output return nothing.
 */
function toolResult(output: z.ZodObject | undefined, value: unknown) {
	if (!output) {
		return callToolResult({ content: [] });
	}
	const data = output.parse(value);
	return callToolResult({ content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data });
}

/** A tool's schemas as agents see them */
function schemas(input: z.ZodObject, output: z.ZodObject | undefined) {
	return {
		inputSchema: z.toJSONSchema(input, { io: 'input' }) as Record<string, unknown>,
		...(output && { outputSchema: z.toJSONSchema(output, { io: 'output' }) as Record<string, unknown> }),
	};
}

/**
 * A tool whose input is checked with a Zod schema and whose result is cut down to its output schema, which are also
 * what agents see. Named when it's added to the server.
 */
function zodTool<Input extends z.ZodObject>({
	description,
	input,
	output,
	annotations,
	handler,
}: {
	description: string;
	input: Input;
	/** Left out when the tool returns nothing */
	output?: z.ZodObject;
	annotations: ToolAnnotations;
	handler: (ctx: ToolCtx, input: z.output<Input>, actor: Actor) => Promise<unknown>;
}) {
	return (name: string) =>
		tool({
			description,
			annotations,
			...schemas(input, output),
			handler: async (ctx, args, user) => {
				const parsed = input.safeParse(args);
				if (!parsed.success) {
					throw new ConvexError(`Invalid input for \`${name}\`:\n${z.prettifyError(parsed.error)}`);
				}
				return toolResult(output, await handler(ctx, parsed.data, await actorOf(ctx, user)));
			},
		});
}

function applyChanges(ctx: ToolCtx, actor: Actor, changes: Change[]) {
	return ctx.runMutation(internal.runs.applyForTeam, { teamId: actor.teamId, changes });
}

const idAlphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/** A dashboard ID like Studio makes, see `createId()` there */
function createDashboardId(): string {
	return [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => idAlphabet[byte % idAlphabet.length]).join('');
}

function dashboardTool(name: DashboardCommandName): ReturnType<typeof tool> {
	const command: {
		description: string;
		input: z.ZodObject;
		output?: z.ZodObject;
		readOnly?: true;
		destructive?: true;
	} = dashboardCommands[name];
	return tool({
		description: command.description,
		annotations: command.readOnly ? readOnly : command.destructive ? removes : edits,
		...schemas(command.input, command.output),
		handler: async (ctx, args, user): Promise<unknown> => {
			const actor = await actorOf(ctx, user);
			if (actor.encrypted) {
				throw new ConvexError(encryptedMessage);
			}
			const { teamId } = actor;
			const reply = await callDashboardSync('agent', {
				teamId: actor.teamId,
				epoch: actor.epoch,
				issued: Date.now(),
				dashboardIds: await ctx.runQuery(internal.cloudDashboards.teamDashboardIds, { teamId }),
				command: name,
				input: args,
				newDashboardId: createDashboardId(),
			});
			if ('error' in reply) {
				throw new ConvexError(reply.error);
			}
			if (reply.created.length > 0) {
				await ctx.runMutation(internal.cloudDashboards.addForAgent, {
					teamId,
					epoch: actor.epoch,
					dashboardIds: reply.created,
				});
			}
			return toolResult(command.output, reply.result);
		},
	});
}

/** Name each tool by its key */
function named(tools: Record<string, (name: string) => ReturnType<typeof tool>>) {
	return Object.fromEntries(Object.entries(tools).map(([name, make]) => [name, make(name)]));
}

const encryptedMessage =
	"The team uses end-to-end encryption, so its dashboards and robot projects are only available through Studio's own agent access.";

/** The parts of the team's storage connection a download link needs, see `connectionSchema` in Studio */
const s3Connection = z.object({
	kind: z.literal('s3'),
	endpoint: z.string(),
	region: z.string(),
	bucket: z.string(),
	accessKeyId: z.string(),
	secretAccessKey: z.string(),
	root: z.string().catch(''),
});

/** Encode a path in storage for a URL, keeping its folders */
const encodeKey = (key: string) =>
	key
		.split('/')
		.map((part) => encodeURIComponent(part))
		.join('/');

/** A link that downloads a file from the team's storage for an hour, or why there isn't one */
async function downloadLink(ctx: ToolCtx, actor: Actor, path: string | undefined) {
	if (path === undefined) {
		return { downloadUnavailable: "It's a YouTube video, see `youtube`." };
	}
	if (actor.encrypted) {
		return { downloadUnavailable: 'The team uses end-to-end encryption, which rules out download links.' };
	}
	const stored = await ctx.runQuery(internal.storage.agentConnection, { teamId: actor.teamId });
	if (stored === null) {
		return { downloadUnavailable: "The team hasn't connected its storage." };
	}
	const connection = s3Connection.safeParse(JSON.parse(stored)).data;
	if (!connection) {
		return { downloadUnavailable: "The team's storage is an SFTP server, which doesn't support download links." };
	}
	const client = new AwsClient({
		accessKeyId: connection.accessKeyId,
		secretAccessKey: connection.secretAccessKey,
		service: 's3',
		region: connection.region,
	});
	const endpoint = connection.endpoint.replace(/\/+$/u, '');
	const url = new URL(
		`${endpoint}/${encodeKey(connection.bucket)}/${encodeKey(
			[connection.root, path]
				.flatMap((part) => part.split('/'))
				.filter(Boolean)
				.join('/'),
		)}`,
	);
	url.searchParams.set('X-Amz-Expires', String(linkLifetime));
	const signed = await client.sign(url.href, { method: 'GET', aws: { signQuery: true } });
	return { downloadUrl: signed.url, downloadExpiresAt: new Date(Date.now() + linkLifetime * 1000).toISOString() };
}

const runId = z.string().describe('The run, from `run_list`');
const fileId = z.string().describe('The file, from `run_get` or `file_list`');
const projectId = z.string().describe('The Cloud robot project, from `robot_list`');
const cursor = z.string().optional().describe("The previous page's `nextCursor`");
const videoFields = {
	camera: z.string().optional().describe('Which camera recorded the video, ex. `Stands`'),
	offset: z
		.number()
		.optional()
		.describe("Seconds, a moment in the video is the moment in the run's log plus the offset, ex. -3.42"),
	youtube: z.string().optional().describe("The video's YouTube link"),
};
const runDetails = {
	start: z.string().optional().describe('When the run started, with its UTC offset, ex. `2027-03-13T16:12:04-07:00`'),
	duration: z.number().optional().describe('Seconds'),
	event: z.string().optional().describe('Ex. `CAPH`'),
	match: z.string().optional().describe('Ex. `Q18`'),
	team: z.int().optional(),
	auto: z.boolean().optional(),
	teleop: z.boolean().optional(),
};
const runKind = z.enum(['qualification', 'elimination', 'practice', 'other']);
const nextCursor = z.string().nullable().describe('Pass it as `cursor` for the next page, `null` after the last page');

const fileOutput = z.object({
	id: z.string(),
	kind: z.enum(['log', 'video']),
	path: z.string().optional().describe("Its path in the team's storage, left out for a YouTube video"),
	size: z.number().optional().describe('Bytes'),
	runId: z.string().optional().describe("Left out until a member's Studio puts it in a run"),
	...videoFields,
	missing: z.literal(true).optional().describe("The team's storage didn't have it when Studio last looked"),
});
const runOutput = z.object({
	id: z.string(),
	...runDetails,
	kind: runKind,
	missingDetails: z.literal(true).optional().describe("Its logs' details haven't been filled in"),
	files: z.array(fileOutput),
});
const robotOutput = z.object({
	projectId: z.string(),
	folder: z.string().describe("The project's folder in the team's storage"),
	file: z.string().describe("The config's file name in the folder"),
	config: z.string(),
	models: z.array(z.object({ path: z.string(), size: z.number().describe('Bytes') })),
});

export const mcp: McpServer = new McpServer(components.mcp, {
	name: 'doglog-cloud',
	title: 'DogLog Cloud',
	version: '1.0.0',
	instructions,
	consentUrl: `${env.STUDIO_ORIGIN}/connect-agent`,
	// Agents sign in with OAuth's redirect, like every MCP client. Device sign-in is only for agents that were pasted a
	// URL, and needs people to compare codes on the consent page.
	deviceFlow: false,
	// Connections last until they're disconnected or the member leaves, see the spec's connected agents
	refreshTokenTtlMs: 365 * 24 * 60 * 60 * 1000,
	toolFilter: async (ctx, user) => {
		const actor = await actorOf(ctx, user).catch(() => undefined);
		return (name) => actor?.encrypted !== true || !readsEncrypted.has(name);
	},
	// Clients cache these, so deprecate a tool, input, or output field for at least 7 days before removing it or
	// changing it incompatibly, see the spec's deprecate before removing. That includes the dashboard commands from
	// Studio's. When adding, renaming, or removing a tool, update `web/src/content/docs/reference/ai-agent-commands.md`.
	tools: named({
		run_list: zodTool({
			description:
				"List the team's runs, newest first: each run's ID, details (start, duration, event, match, team, whether it has auto and teleop), kind of match, and files. With `search`, the runs with a file whose path matches it, ex. `CAPH Q18`. Otherwise a page at a time, pass `nextCursor` as `cursor` for the next page. A page can hold fewer runs than `limit` once filtered.",
			input: z.strictObject({
				search: z.string().min(1).optional().describe("Words in a file's path, ex. an event, match, or date"),
				event: z.string().optional().describe('Only runs at this event, ex. `CAPH`'),
				kind: runKind.optional(),
				withVideo: z.boolean().optional().describe('Only runs with a video, or without one'),
				missingFiles: z.boolean().optional().describe("Only runs with files storage didn't have, or without"),
				missingDetails: z.boolean().optional().describe("Only runs whose logs' details haven't been filled in"),
				cursor,
				limit: z.int().min(1).max(200).default(50),
			}),
			output: z.object({ runs: z.array(runOutput), nextCursor }),
			annotations: readOnly,
			handler: (ctx, { cursor: from, ...input }, actor) =>
				ctx.runQuery(internal.runs.agentList, { ...input, teamId: actor.teamId, cursor: from ?? null }),
		}),
		run_get: zodTool({
			description: 'Get a run with its details and files.',
			input: z.strictObject({ runId }),
			output: runOutput,
			annotations: readOnly,
			handler: (ctx, input, actor) => ctx.runQuery(internal.runs.agentGet, { ...input, teamId: actor.teamId }),
		}),
		run_update: zodTool({
			description:
				"Change a run's details, the same ones Studio works out from its logs. Returns the run like `run_get`.",
			input: z.strictObject({
				runId,
				details: z.strictObject(runDetails),
			}),
			output: runOutput,
			annotations: edits,
			handler: async (ctx, { runId: id, details }, actor) => {
				const run = await ctx.runQuery(internal.runs.agentGet, { teamId: actor.teamId, runId: id });
				await applyChanges(ctx, actor, [{ type: 'details', run: { id: run.id }, details }]);
				return ctx.runQuery(internal.runs.agentGet, { teamId: actor.teamId, runId: id });
			},
		}),
		run_delete: zodTool({
			description:
				"Remove a run and its files from Cloud. It doesn't delete anything from the team's storage. Use it only when the user asked.",
			input: z.strictObject({ runId }),
			annotations: removes,
			handler: async (ctx, { runId: id }, actor) => {
				const run = await ctx.runQuery(internal.runs.agentGet, { teamId: actor.teamId, runId: id });
				await applyChanges(ctx, actor, [{ type: 'removeRun', run: run.id }]);
			},
		}),
		file_list: zodTool({
			description: "List the team's logs and videos in path order, a page at a time. Get a file's run with `run_get`.",
			input: z.strictObject({ cursor, limit: z.int().min(1).max(500).default(100) }),
			output: z.object({ files: z.array(fileOutput), nextCursor }),
			annotations: readOnly,
			handler: (ctx, { cursor: from, limit }, actor) =>
				ctx.runQuery(internal.runs.listForTeam, { teamId: actor.teamId, cursor: from ?? null, limit }),
		}),
		file_get: zodTool({
			description: `Get a log or video, with a link that downloads it from the team's storage for an hour (\`downloadUrl\`), or why there isn't one (\`downloadUnavailable\`). Read a downloaded log with wpilog-parser.`,
			input: z.strictObject({ fileId }),
			output: fileOutput.extend({
				downloadUrl: z.string().optional(),
				downloadExpiresAt: z.string().optional().describe('When `downloadUrl` stops working'),
				downloadUnavailable: z.string().optional().describe("Why there's no `downloadUrl`"),
			}),
			annotations: { ...readOnly, openWorldHint: true },
			handler: async (ctx, input, actor) => {
				const file = await ctx.runQuery(internal.runs.agentFile, { ...input, teamId: actor.teamId });
				return { ...file, ...(await downloadLink(ctx, actor, file.path)) };
			},
		}),
		file_update: zodTool({
			description: "Change a video's camera, sync offset, or YouTube link, or move a file to another run.",
			input: z.strictObject({
				fileId,
				...videoFields,
				runId: z.string().optional().describe('The run to move the file to, from `run_list`'),
			}),
			output: fileOutput,
			annotations: edits,
			handler: async (ctx, { fileId: id, runId: toRun, ...video }, actor) => {
				const teamId = actor.teamId;
				const file = await ctx.runQuery(internal.runs.agentFile, { teamId, fileId: id });
				const changes: Change[] = [];
				if (Object.values(video).some((value) => value !== undefined)) {
					if (file.kind !== 'video') {
						throw new ConvexError('Only videos have a camera, sync offset, or YouTube link, and this file is a log.');
					}
					changes.push({ type: 'update', file: { id: file.id }, ...video });
				}
				if (toRun !== undefined) {
					const run = await ctx.runQuery(internal.runs.agentGet, { teamId, runId: toRun });
					changes.push({ type: 'assign', file: { id: file.id }, run: { id: run.id } });
				}
				await applyChanges(ctx, actor, changes);
				return ctx.runQuery(internal.runs.agentFile, { teamId, fileId: id });
			},
		}),
		file_delete: zodTool({
			description:
				"Remove a log or video from Cloud. It stays in the team's storage, where Studio may find it again. Use it only when the user asked.",
			input: z.strictObject({ fileId }),
			annotations: removes,
			handler: async (ctx, { fileId: id }, actor) => {
				const file = await ctx.runQuery(internal.runs.agentFile, { teamId: actor.teamId, fileId: id });
				await applyChanges(ctx, actor, [{ type: 'remove', file: { id: file.id } }]);
			},
		}),
		...Object.fromEntries(
			Object.keys(dashboardCommands).map((name) => [name, () => dashboardTool(name as DashboardCommandName)]),
		),
		robot_list: zodTool({
			description:
				"List the team's Cloud robot projects: each one's ID, the names of its robots, its folder in the team's storage, and how many models it has.",
			input: z.strictObject({}),
			output: z.object({
				projects: z.array(
					z.object({
						projectId: z.string(),
						robots: z.array(z.string()).describe("Its robots' names"),
						folder: z.string().describe("The project's folder in the team's storage"),
						models: z.int().describe('How many models it has'),
					}),
				),
			}),
			annotations: readOnly,
			handler: async (ctx, _input, actor) => ({
				projects: await ctx.runQuery(internal.robotProjects.agentList, { teamId: actor.teamId }),
			}),
		}),
		robot_get: zodTool({
			description:
				"Get a Cloud robot project: its config as written, comments included, and its models' paths in the project's folder.",
			input: z.strictObject({ projectId }),
			output: robotOutput,
			annotations: readOnly,
			handler: (ctx, input, actor) => ctx.runQuery(internal.robotProjects.agentGet, { ...input, teamId: actor.teamId }),
		}),
		robot_update: zodTool({
			description:
				"Replace a Cloud robot project's config, which every member's Studio then draws its robots with. It must be a valid project, and its robots' names can't be used by another Cloud project. You can't add models, they can only reference ones the project already has.",
			input: z.strictObject({ projectId, config: z.string().min(1).describe('The whole config, as JSON or JSONC') }),
			output: robotOutput,
			annotations: edits,
			handler: async (ctx, input, actor) => {
				await ctx.runMutation(internal.robotProjects.agentUpdate, { ...input, teamId: actor.teamId });
				return ctx.runQuery(internal.robotProjects.agentGet, { projectId: input.projectId, teamId: actor.teamId });
			},
		}),
		robot_delete: zodTool({
			description:
				"Remove a Cloud robot project from Cloud, so members' Studios forget it. Its models stay in the team's storage. Use it only when the user asked.",
			input: z.strictObject({ projectId }),
			annotations: removes,
			handler: async (ctx, input, actor) => {
				await ctx.runMutation(internal.robotProjects.agentDelete, { ...input, teamId: actor.teamId });
			},
		}),
	}),
});

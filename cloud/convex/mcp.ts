// Cloud's hosted MCP server, see the cloud-mcp spec. The MCP component handles OAuth and the protocol, and `agents.ts`
// decides who connections act as. Its commands are defined with Studio's, see `cloudCommands`, and check the
// connection on each call. Studio runs the same commands as its signed-in member with `run`. Cloud dashboard commands
// run in the dashboard sync Worker, see `cloud/worker/agent`. Only imports what doesn't import `agents.ts`, which
// builds on this.
import { callToolResult, McpServer, PROTOCOL_VERSIONS, type ToolCtx, tool } from '@convex-dev/mcp';
import { AwsClient } from 'aws4fetch';
// The generic action, so its context is the `ToolCtx` tools get
import { actionGeneric } from 'convex/server';
import { ConvexError, v } from 'convex/values';
import * as z from 'zod';
import {
	type CloudAccess,
	type CloudCommand,
	type CloudCommandName,
	cloudCommands,
	mergeConnection,
	publicConnection,
	holdsTeamSecret,
	storageConnection,
} from '@doglog/dashboards/agent/cloud-commands';
import { type DashboardCommand, type DashboardCommandName, dashboardCommands } from '../worker/agent/commands';
import { track } from './analytics';
import { components, internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { env } from './_generated/server';
import { callDashboardSync } from './dashboardSync';
import type { Change } from './runs';

type Team = { id: Id<'teams'>; name: string; epoch: number; encrypted: boolean };

/** Who a connection acts as, see `actor` in `agents.ts` */
type Actor =
	| {
			principal: string;
			connection: 'account';
			userId: Id<'users'>;
			displayName: string | null;
			membership: { id: Id<'memberships'>; role: 'admin' | 'member' } | null;
			team: Team | null;
	  }
	| { principal: string; connection: 'team'; team: Team };

/** How long a download link works, see the spec's download links */
const linkLifetime = 60 * 60;

const instructions = `DogLog Cloud keeps an FRC team's runs, Cloud dashboards, and Cloud robot projects for DogLog Studio, along with its members, invites, and storage connection. A run's files, robot logs and match videos, stay in the team's own storage. These tools act as the account that connected you, on whatever team it's on, or as the team itself if an admin connected you that way. \`account_get\` says which. An account without a team can create one or join one with an invite link.

Each dashboard's layout is a tree: a split puts its children side by side (\`row\`) or stacks them (\`column\`), and each leaf is a pane. A pane shows one widget, or nothing. A widget's bindings are the entries it shows, bound by entry name. \`dashboard_get\` returns the IDs other commands take. Every member sees changes to Cloud dashboards right away in Studio.

Tools never return log values. To analyze a run, get its log's download link with \`file_get\` and read the log with the wpilog-parser library (and its skill, if you have it). Anyone with a link can download the file for an hour, so share links only with the user. Never send Cloud a team secret, the part of an invite or Add a device link after \`#\`.

When the team uses end-to-end encryption, dashboard and robot tools aren't listed and there are no download links. Use Studio's own agent access (\`doglog mcp\` on desktop, or WebMCP in the web app) for those then. Only a person can change end-to-end encryption.`;

const encryptedMessage =
	"The team uses end-to-end encryption, so its dashboards, robot projects, and invite links are only available through Studio's own agent access.";

function actorOf(ctx: ToolCtx, principal: string): Promise<Actor> {
	return ctx.runQuery(internal.agents.actor, { principal });
}

const notOnTeam = "You're not on a team. Join one with `member_create`, or create one with `team_create`.";

/** The name an agent's app gave when it connected, ex. Claude, or the host of its client metadata document */
async function clientName(ctx: ToolCtx, clientId: string | undefined) {
	if (clientId === undefined) {
		return undefined;
	}
	if (URL.canParse(clientId)) {
		return new URL(clientId).hostname;
	}
	return (await ctx.runQuery(components.mcp.clients.get, { clientId }))?.clientName;
}

/**
 * Run a command as the connection's actor and record the call for analytics, see `$mcp_tool_call` in `analytics.ts`.
 * `connection` is the hosted MCP server's, `undefined` for Studio's own agent.
 */
async function recordCall<T>(
	ctx: ToolCtx,
	name: string,
	principal: string,
	connection: { id: string; clientId: string | undefined } | undefined,
	call: (actor: Actor) => Promise<T>,
): Promise<T> {
	const start = Date.now();
	const actor = await actorOf(ctx, principal);
	let failed = false;
	let refused = false;
	try {
		return await call(actor);
	} catch (error) {
		failed = true;
		// Refusals and invalid input are the agent's to fix
		refused = error instanceof ConvexError;
		throw error;
	} finally {
		await track(
			ctx,
			actor.connection === 'account' ? actor.userId : actor.team.id,
			{
				event: '$mcp_tool_call',
				team_id: actor.team?.id,
				source: connection ? 'agent' : 'studio',
				$mcp_source: 'posthog_mcp_analytics',
				$mcp_server_name: 'doglog',
				$session_id: connection?.id ?? principal,
				$mcp_tool_name: name,
				$mcp_resource_name: name,
				$mcp_is_error: failed,
				$mcp_error_type: failed ? (refused ? 'validation' : 'error') : undefined,
				$mcp_duration_ms: Date.now() - start,
				$mcp_client_name: await clientName(ctx, connection?.clientId),
			},
			new Date(start),
		);
	}
}

/** Why the actor can't run a command with `access`, see `CloudAccess` */
function refusal(access: CloudAccess, actor: Actor): string | undefined {
	const membership = actor.connection === 'account' ? actor.membership : null;
	switch (access) {
		case 'any': {
			return undefined;
		}
		case 'account': {
			return actor.connection === 'account' ? undefined : "A team connection doesn't act as an account.";
		}
		case 'noTeam': {
			if (actor.team === null) {
				return undefined;
			}
			return actor.connection === 'team'
				? "A team connection can't join or create a team."
				: `You're already on ${actor.team.name}, and an account can only be on one team.`;
		}
		case 'team': {
			return actor.team === null ? notOnTeam : undefined;
		}
		case 'member': {
			if (actor.connection === 'team') {
				return "Only a member's own connection can do that, not the team's.";
			}
			return membership ? undefined : notOnTeam;
		}
		case 'admin': {
			if (actor.connection === 'team') {
				return "Only an admin's own connection can do that, not the team's.";
			}
			return membership?.role === 'admin' ? undefined : membership ? 'Only team admins can do that.' : notOnTeam;
		}
	}
}

/** Every hosted command, with who can run it, see `CloudCommand` */
const commandAccess: Record<string, Pick<CloudCommand, 'access' | 'needsReadable'>> = {
	...cloudCommands,
	...Object.fromEntries(
		Object.keys(dashboardCommands).map((name) => [name, { access: 'team', needsReadable: true } as const]),
	),
};

/** Whether the actor can run a command now, which the hosted server only lists then */
function available(name: string, actor: Actor): boolean {
	const command = commandAccess[name];
	return (
		command !== undefined &&
		refusal(command.access, actor) === undefined &&
		!(command.needsReadable === true && actor.team?.encrypted === true)
	);
}

const secretMessage =
	"The input has a team secret, the part of an invite or Add a device link after `#`. Cloud never accepts it, so send the link without that part, and have the user open the whole link in Studio so their device gets the secret. The call didn't do anything.";

/** A command's result: what it did, then what its output lists as compact JSON and as structured content */
function toolResult(summary: string, result: Record<string, unknown> | undefined) {
	return callToolResult({
		content: [
			{ type: 'text', text: summary },
			...(result ? [{ type: 'text' as const, text: JSON.stringify(result) }] : []),
		],
		...(result && { structuredContent: result }),
	});
}

/** A tool's schemas as agents see them */
function schemas(input: z.ZodObject, output: z.ZodObject | undefined) {
	return {
		inputSchema: z.toJSONSchema(input, { io: 'input' }) as Record<string, unknown>,
		...(output && { outputSchema: z.toJSONSchema(output, { io: 'output' }) as Record<string, unknown> }),
	};
}

function teamOf(actor: Actor): Team {
	if (!actor.team) {
		throw new ConvexError(notOnTeam);
	}
	return actor.team;
}

function membershipOf(actor: Actor) {
	if (actor.connection !== 'account' || !actor.membership) {
		throw new ConvexError(notOnTeam);
	}
	return actor.membership;
}

function userOf(actor: Actor) {
	if (actor.connection !== 'account') {
		throw new ConvexError("A team connection doesn't act as an account.");
	}
	return actor.userId;
}

function applyChanges(ctx: ToolCtx, actor: Actor, changes: Change[]) {
	return ctx.runMutation(internal.runs.applyForTeam, {
		teamId: teamOf(actor).id,
		changes,
		source: 'agent',
		...(actor.connection === 'account' ? { userId: actor.userId } : {}),
	});
}

/** The parts of the team's storage connection a download link needs, see `storageConnection` */
async function downloadLink(ctx: ToolCtx, actor: Actor, path: string | undefined) {
	if (path === undefined) {
		return { downloadUnavailable: "It's a YouTube video, see `youtube`." };
	}
	const team = teamOf(actor);
	if (team.encrypted) {
		return { downloadUnavailable: 'The team uses end-to-end encryption, which rules out download links.' };
	}
	const stored = await ctx.runQuery(internal.storage.agentConnection, { teamId: team.id });
	const connection = stored === null ? null : storageConnection.safeParse(JSON.parse(stored)).data;
	if (!connection) {
		return { downloadUnavailable: "The team hasn't connected its storage." };
	}
	if (connection.kind === 'sftp') {
		return { downloadUnavailable: "The team's storage is an SFTP server, which doesn't support download links." };
	}
	const client = new AwsClient({
		accessKeyId: connection.accessKeyId,
		secretAccessKey: connection.secretAccessKey,
		service: 's3',
		region: connection.region,
	});
	const endpoint = connection.endpoint.replace(/\/+$/u, '');
	const encodeKey = (key: string) =>
		key
			.split('/')
			.map((part) => encodeURIComponent(part))
			.join('/');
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

function describeAccount(actor: Actor) {
	return {
		connection: actor.connection,
		displayName: actor.connection === 'account' ? actor.displayName : null,
		team: actor.team && {
			id: actor.team.id,
			name: actor.team.name,
			role: actor.connection === 'account' ? actor.membership?.role : undefined,
		},
	};
}

/** An invite link's code, from the link or the code itself */
function inviteToken(invite: string): string {
	const trimmed = invite.trim();
	if (!URL.canParse(trimmed)) {
		return trimmed;
	}
	const token = new URL(trimmed).searchParams.get('invite');
	if (token === null) {
		throw new ConvexError("That link isn't an invite link, which has `?invite=` in it.");
	}
	return token;
}

const inviteLink = (token: string) => {
	const url = new URL('/cloud', env.STUDIO_ORIGIN);
	url.searchParams.set('invite', token);
	return url.href;
};

const getTeam = (ctx: ToolCtx, teamId: Id<'teams'>) => ctx.runQuery(internal.teams.agentGet, { teamId });

type Handlers = {
	[Name in CloudCommandName]: (
		ctx: ToolCtx,
		input: z.output<(typeof cloudCommands)[Name]['input']>,
		actor: Actor,
	) => Promise<unknown>;
};

/** What each command does, once its input and the actor's access are checked */
const handlers: Handlers = {
	account_get: async (_ctx, _input, actor) => describeAccount(actor),
	account_update: async (ctx, { displayName }, actor) => {
		await ctx.runMutation(internal.users.agentSetDisplayName, { userId: userOf(actor), displayName });
		return describeAccount(await actorOf(ctx, actor.principal));
	},

	team_get: (ctx, _input, actor) => getTeam(ctx, teamOf(actor).id),
	team_create: async (ctx, { name }, actor) =>
		getTeam(ctx, await ctx.runMutation(internal.teams.agentCreate, { userId: userOf(actor), name })),
	team_update: async (ctx, { defaultTeamNumber }, actor) => {
		await ctx.runMutation(internal.teams.agentUpdateDefaults, {
			membershipId: membershipOf(actor).id,
			teamNumber: defaultTeamNumber,
		});
		return getTeam(ctx, teamOf(actor).id);
	},

	member_list: (ctx, _input, actor) =>
		ctx.runQuery(internal.teams.agentMembers, {
			teamId: teamOf(actor).id,
			membershipId: actor.connection === 'account' ? actor.membership?.id : undefined,
		}),
	member_create: async (ctx, { invite }, actor) =>
		getTeam(
			ctx,
			await ctx.runMutation(internal.invites.agentAccept, { userId: userOf(actor), token: inviteToken(invite) }),
		),
	member_update: async (ctx, { memberId, role }, actor) => {
		const membershipId = membershipOf(actor).id;
		await ctx.runMutation(internal.teams.agentSetRole, { membershipId, memberId, role });
		return ctx.runQuery(internal.teams.agentMembers, { teamId: teamOf(actor).id, membershipId });
	},
	member_delete: async (ctx, { memberId, disconnectAgents }, actor) => ({
		left: await ctx.runMutation(internal.teams.agentRemove, {
			membershipId: membershipOf(actor).id,
			memberId,
			disconnectAgents: disconnectAgents === true,
		}),
	}),

	invite_get: async (ctx, _input, actor) => {
		const token = await ctx.runQuery(internal.invites.agentGet, { membershipId: membershipOf(actor).id });
		return { link: token === null ? null : inviteLink(token) };
	},
	invite_create: async (ctx, _input, actor) => ({
		link: inviteLink(await ctx.runMutation(internal.invites.agentIssue, { membershipId: membershipOf(actor).id })),
	}),
	invite_delete: async (ctx, _input, actor) => {
		await ctx.runMutation(internal.invites.agentRevoke, { membershipId: membershipOf(actor).id });
	},

	storage_get: async (ctx, _input, actor) => {
		const team = teamOf(actor);
		if (team.encrypted) {
			return { connection: null, encrypted: true };
		}
		const stored = await ctx.runQuery(internal.storage.agentConnection, { teamId: team.id });
		return { connection: stored === null ? null : publicConnection(storageConnection.parse(JSON.parse(stored))) };
	},
	storage_update: async (ctx, changes, actor) => {
		const team = teamOf(actor);
		if (team.encrypted) {
			throw new ConvexError(
				"The team uses end-to-end encryption, so only Studio can change its storage connection. Ask the user to change it on Studio's Cloud page, or use Studio's own agent access.",
			);
		}
		const stored = await ctx.runQuery(internal.storage.agentConnection, { teamId: team.id });
		const merged = mergeConnection(stored === null ? null : storageConnection.parse(JSON.parse(stored)), changes);
		if ('error' in merged) {
			throw new ConvexError(merged.error);
		}
		await ctx.runMutation(internal.storage.agentSave, {
			membershipId: membershipOf(actor).id,
			connection: JSON.stringify(merged.connection),
		});
		return {
			connection: publicConnection(merged.connection),
			warning:
				"Cloud saved it without checking that it works. Ask the user to check it from the storage settings on Studio's Cloud page.",
		};
	},
	storage_delete: async (ctx, _input, actor) => {
		await ctx.runMutation(internal.storage.agentRemove, { membershipId: membershipOf(actor).id });
	},

	run_list: (ctx, { cursor: from, ...input }, actor) =>
		ctx.runQuery(internal.runs.agentList, { ...input, teamId: teamOf(actor).id, cursor: from ?? null }),
	run_get: (ctx, input, actor) => ctx.runQuery(internal.runs.agentGet, { ...input, teamId: teamOf(actor).id }),
	run_update: async (ctx, { runId, details }, actor) => {
		const teamId = teamOf(actor).id;
		const run = await ctx.runQuery(internal.runs.agentGet, { teamId, runId });
		await applyChanges(ctx, actor, [{ type: 'details', run: { id: run.id }, details }]);
		return ctx.runQuery(internal.runs.agentGet, { teamId, runId });
	},
	run_delete: async (ctx, { runId }, actor) => {
		const run = await ctx.runQuery(internal.runs.agentGet, { teamId: teamOf(actor).id, runId });
		await applyChanges(ctx, actor, [{ type: 'removeRun', run: run.id }]);
	},
	file_list: (ctx, { cursor: from, limit }, actor) =>
		ctx.runQuery(internal.runs.listForTeam, { teamId: teamOf(actor).id, cursor: from ?? null, limit }),
	file_get: async (ctx, input, actor) => {
		const file = await ctx.runQuery(internal.runs.agentFile, { ...input, teamId: teamOf(actor).id });
		return { ...file, ...(await downloadLink(ctx, actor, file.path)) };
	},
	file_update: async (ctx, { fileId, runId: toRun, ...video }, actor) => {
		const teamId = teamOf(actor).id;
		const file = await ctx.runQuery(internal.runs.agentFile, { teamId, fileId });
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
		return ctx.runQuery(internal.runs.agentFile, { teamId, fileId });
	},
	file_delete: async (ctx, { fileId }, actor) => {
		const file = await ctx.runQuery(internal.runs.agentFile, { teamId: teamOf(actor).id, fileId });
		await applyChanges(ctx, actor, [{ type: 'remove', file: { id: file.id } }]);
	},

	robot_list: async (ctx, _input, actor) => ({
		projects: await ctx.runQuery(internal.robotProjects.agentList, { teamId: teamOf(actor).id }),
	}),
	robot_get: (ctx, input, actor) =>
		ctx.runQuery(internal.robotProjects.agentGet, { ...input, teamId: teamOf(actor).id }),
	robot_update: async (ctx, input, actor) => {
		const teamId = teamOf(actor).id;
		await ctx.runMutation(internal.robotProjects.agentUpdate, { ...input, teamId });
		return ctx.runQuery(internal.robotProjects.agentGet, { projectId: input.projectId, teamId });
	},
	robot_delete: async (ctx, input, actor) => {
		await ctx.runMutation(internal.robotProjects.agentDelete, { ...input, teamId: teamOf(actor).id });
	},
};

/** Check a command's input and the actor's access, then run it, returning its input and what its output lists */
async function runCommand(ctx: ToolCtx, name: CloudCommandName, args: unknown, actor: Actor) {
	const command: CloudCommand = cloudCommands[name];
	if (holdsTeamSecret(args)) {
		throw new ConvexError(secretMessage);
	}
	const refused = refusal(command.access, actor);
	if (refused !== undefined) {
		throw new ConvexError(refused);
	}
	if (command.needsReadable === true && actor.team?.encrypted === true) {
		throw new ConvexError(encryptedMessage);
	}
	const input = command.input.safeParse(args ?? {});
	if (!input.success) {
		throw new ConvexError(`Invalid input for \`${name}\`:\n${z.prettifyError(input.error)}`);
	}
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The input was just checked with the command's schema
	const handler = handlers[name] as (ctx: ToolCtx, input: unknown, actor: Actor) => Promise<unknown>;
	const value = await handler(ctx, input.data, actor);
	return { input: input.data, result: command.output?.parse(value) };
}

function cloudTool(name: CloudCommandName): ReturnType<typeof tool> {
	const command: CloudCommand = cloudCommands[name];
	return tool({
		title: command.title,
		description: command.description,
		annotations: command.annotations,
		...schemas(command.input, command.output),
		handler: (ctx, args, user) =>
			recordCall(ctx, name, user.userId, { id: user.connectionId, clientId: user.clientId }, async (actor) => {
				const { input, result } = await runCommand(ctx, name, args, actor);
				return toolResult(command.summary(result, input), result);
			}),
	});
}

const idAlphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/** A dashboard ID like Studio makes, see `createId()` there */
function createDashboardId(): string {
	return [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => idAlphabet[byte % idAlphabet.length]).join('');
}

function dashboardTool(name: DashboardCommandName): ReturnType<typeof tool> {
	const command: DashboardCommand = dashboardCommands[name];
	return tool({
		title: command.title,
		description: command.description,
		annotations: command.annotations,
		...schemas(command.input, command.output),
		handler: (ctx, args, user): Promise<unknown> =>
			recordCall(ctx, name, user.userId, { id: user.connectionId, clientId: user.clientId }, async (actor) => {
				if (holdsTeamSecret(args)) {
					throw new ConvexError(secretMessage);
				}
				const input = command.input.safeParse(args ?? {});
				if (!input.success) {
					throw new ConvexError(`Invalid input for \`${name}\`:\n${z.prettifyError(input.error)}`);
				}
				const team = teamOf(actor);
				if (team.encrypted) {
					throw new ConvexError(encryptedMessage);
				}
				const reply = await callDashboardSync('agent', {
					teamId: team.id,
					epoch: team.epoch,
					issued: Date.now(),
					dashboardIds: await ctx.runQuery(internal.cloudDashboards.teamDashboardIds, { teamId: team.id }),
					command: name,
					input: args,
					newDashboardId: createDashboardId(),
				});
				if ('error' in reply) {
					throw new ConvexError(reply.error);
				}
				if (reply.created.length > 0) {
					await ctx.runMutation(internal.cloudDashboards.addForAgent, {
						teamId: team.id,
						epoch: team.epoch,
						dashboardIds: reply.created,
					});
				}
				const result = command.output?.parse(reply.result);
				return toolResult(command.summary(result, input.data), result);
			}),
	});
}

/**
 * Run a Cloud command as the signed-in member, for Studio's own agent commands, which offer the same ones, see
 * `@/agent/cloud-handlers` in Studio. Returns what its output lists, or `null`.
 */
export const run = actionGeneric({
	args: { name: v.string(), args: v.any() },
	handler: async (ctx, { name, args }): Promise<unknown> => {
		const userId = await ctx.runQuery(internal.agents.callerUserId, {});
		if (userId === null) {
			throw new ConvexError('Sign in to DogLog Cloud in Studio first.');
		}
		if (!Object.hasOwn(cloudCommands, name)) {
			throw new ConvexError(`There's no Cloud command \`${name}\`.`);
		}
		const { result } = await recordCall(ctx, name, `user:${userId}`, undefined, (actor) =>
			runCommand(ctx, name as CloudCommandName, args, actor),
		);
		return result ?? null;
	},
});

const serverInfo = {
	name: 'doglog',
	title: 'DogLog Cloud',
	icons: [{ src: 'https://doglog.studio/logo.svg', mimeType: 'image/svg+xml', sizes: ['any'] }],
	version: '1.0.0',
};

export function serverCard() {
	return {
		$schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
		...serverInfo,
		// Cards require a reverse-DNS namespace. The server also uses its short name in CLI setup instructions.
		name: `studio.doglog/${serverInfo.name}`,
		description: "Manage your team's robot runs, files, dashboards and projects in DogLog Cloud.",
		websiteUrl: 'https://doglog.dev/guides/connecting-an-ai-agent#connect-to-cloud',
		remotes: [{ type: 'streamable-http', url: mcp.resource, supportedProtocolVersions: PROTOCOL_VERSIONS }],
	};
}

export const mcp: McpServer = new McpServer(components.mcp, {
	...serverInfo,
	instructions,
	consentUrl: `${env.STUDIO_ORIGIN}/connect-agent`,
	// Agents sign in with OAuth's redirect, like every MCP client. Device sign-in is only for agents that were pasted a
	// URL, and needs people to compare codes on the consent page.
	deviceFlow: false,
	// Connections last until they're disconnected or the account is deleted, see the spec's connected agents
	refreshTokenTtlMs: 365 * 24 * 60 * 60 * 1000,
	toolFilter: async (ctx, user) => {
		const actor = await actorOf(ctx, user.userId).catch(() => undefined);
		return (name) => actor !== undefined && available(name, actor);
	},
	// Clients cache these, so deprecate a tool, input, or output field for at least 7 days before removing it or
	// changing it incompatibly, see the spec's deprecate before removing. That includes the commands shared with
	// Studio's. When adding, renaming, or removing a tool, update `docs/src/content/docs/reference/ai-agent-commands.md`.
	tools: {
		...Object.fromEntries(Object.keys(cloudCommands).map((name) => [name, cloudTool(name as CloudCommandName)])),
		...Object.fromEntries(
			Object.keys(dashboardCommands).map((name) => [name, dashboardTool(name as DashboardCommandName)]),
		),
	},
});

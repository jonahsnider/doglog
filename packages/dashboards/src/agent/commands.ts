// The commands agents can run in Studio, with their inputs. `pnpm agent:schema` in Studio exports them in Node for the
// desktop app's MCP server and `doglog` command. Handlers are in `studio/src/agent/handlers.ts`.
// oxlint-disable max-lines -- Every agent command's schema and description is kept together
import { builtInFunctions } from '@team581/log-formula';
import * as z from 'zod';
import { entryKinds } from '../data/entry-kind.ts';
import { extensionCommands } from './extension-commands.ts';
import { cloudCommands, downloadableFile, teamOutput } from './cloud-commands.ts';
import {
	type AgentPlatform,
	toolHints,
	bindingId,
	color,
	command,
	type CommandDefinition,
	computedCheck,
	count,
	dashboardId,
	dashboardSummary,
	describedDashboard,
	describedSettings,
	describedSources,
	describedTimeline,
	direction,
	empty,
	entryName,
	ghost,
	hidden,
	robot,
	layoutSchema,
	savedFile,
	savePath,
	sourceTime,
	paneId,
	settingsSchema,
	size,
	widgetSchema,
	widgetWithBindings,
} from './schemas.ts';

/** Changes only when commands change incompatibly, the desktop MCP server refuses windows with another version */
export const agentApiVersion = 2;

export const agentInstructions = `DogLog Studio shows FRC robot logs (WPILOG files) and live robot data on dashboards. With these commands you can build and arrange dashboards for the user, save images of them to check how they look, save videos of them to share, open a log or connect to the robot, move the timeline cursor to a moment, and change settings.

Each dashboard's layout is a tree: a split puts its children side by side (\`row\`) or stacks them (\`column\`), and each leaf is a pane. A pane shows one widget, or nothing. A widget's bindings are the entries it shows, bound by entry name. \`dashboard_get\` returns the IDs other commands take, and points out bindings that won't show what you meant.

Commands never return entry values. To analyze data, ex. to find when something happened, read the log with the wpilog-parser library (and its skill, if you have it), then show the user that moment with \`timeline_update\`.`;

const computedName = z
	.string()
	.min(1)
	.describe("Full name of the computed entry, ex. `/Drive/Speed`. It can't be the name of a logged entry.");

const computedInput = {
	name: computedName,
	formula: z.string().min(1).describe('The formula, ex. `hypot(Drive.VelocityX, Drive.VelocityY)`'),
	unit: z.string().min(1).optional().describe("Unit to show it in, ex. `in`. Left out, it's the formula's own unit."),
};

const functionList = builtInFunctions
	.map((fn) => `\`${fn.signature ?? fn.name}\`: ${fn.description ?? ''}`.trim())
	.join('; ');

const dashboardReturns = 'Returns the dashboard like `dashboard_get`.';

const localDashboard = describedDashboard.extend({ shared: z.boolean() });

function sourcesSummary({ sources }: z.output<typeof describedSources>): string {
	if (sources.length === 0) {
		return 'No source is open.';
	}
	const names = sources.map((source) => `${source.fileName ?? source.host} (${source.status})`);
	return `${count(sources.length, 'source is', 'sources are')} open: ${names.join(', ')}.`;
}

function timelineSummary({ time, start, end, live }: z.output<typeof describedTimeline>): string {
	if (start === null || end === null) {
		return 'No source has data yet.';
	}
	return `The cursor is ${live ? 'following live data' : `at ${time ?? start} s`}, and the sources span ${start} to ${end} s.`;
}

const simulatorFields = {
	host: z
		.string()
		.trim()
		.min(1)
		.optional()
		.describe('Simulator hostname, IP address, or WebSocket base URL. Defaults to localhost.'),
	port: z
		.int()
		.min(1)
		.max(65535)
		.optional()
		.describe('NetworkTables port. Defaults to 5810 for a hostname or IP address.'),
};
const relayId = z
	.string()
	.min(1)
	.optional()
	.describe('Linked robot ID from `relay_list` for a read-only remote connection.');

const runId = z
	.string()
	.min(1)
	.optional()
	.describe("A Cloud run from `run_list`, to open its logs from the team's storage");

// Cloud commands that work differently in Studio, see the cloud-mcp spec. Studio runs the rest in Cloud as its signed-in
// member, see `studio/src/agent/cloud-handlers.ts`.

const invitePart = `Studio shows the link to the user instead of returning it when the team uses end-to-end encryption, since the link has the team secret then.`;

const localInvite = z.object({
	link: z
		.string()
		.nullable()
		.optional()
		.describe(
			'Anyone signed in to Cloud can join the team with it, `null` without one. Left out when Studio showed it to the user instead.',
		),
	shown: z.literal(true).optional().describe('Studio showed the link to the user, see the description'),
});

const inviteSummary =
	(found: string) =>
	({ link, shown }: z.output<typeof localInvite>): string => {
		if (shown === true) {
			return "Showed your invite link to the user on Studio's Cloud page, since it has the team secret.";
		}
		return link === null || link === undefined ? "You haven't made an invite link." : found;
	};

const robotProjectId = z.string().describe('The robot project, from `robot_list`');

const localRobot = z.object({
	projectId: z.string(),
	cloud: z.boolean().describe("Whether it's one of the team's Cloud projects, otherwise it was added on this device"),
	robots: z.array(z.string()).describe("Its robots' names"),
	folder: z.string().describe("A Cloud project's folder in the team's storage, or the folder on this device"),
	file: z.string().optional().describe("The config's file name in the folder"),
	config: z.string().optional().describe('The config as written, comments included'),
	models: z.array(z.object({ path: z.string(), size: z.number().optional().describe('Bytes') })),
	problems: z.array(z.string()).optional().describe('What keeps Studio from drawing its robots'),
	warning: z.string().optional(),
});

const robotSummary = (action: string) => (project: z.output<typeof localRobot>) => {
	const robots = project.robots.length === 0 ? 'no robots' : project.robots.join(', ');
	const problems = project.problems === undefined ? '' : ` It has ${count(project.problems.length, 'problem')}.`;
	const warning = project.warning === undefined ? '' : ` ${project.warning}`;
	return `${action} the project in ${project.folder}, with ${robots}.${problems}${warning}`;
};

const tunableScalar = z.union([z.number(), z.boolean(), z.string()]);
const tunableValue = z.union([tunableScalar, z.array(tunableScalar).readonly()]);
const tunableName = z.string().describe('Full entry name, ex. `/Tunables/Elevator/kP`');

const localCloudCommands = {
	...cloudCommands,
	member_create: command({
		title: cloudCommands.member_create.title,
		annotations: cloudCommands.member_create.annotations,
		description:
			'Join a team with an invite link. Pass the whole link: with end-to-end encryption, the part after `#` is the team secret, which Studio keeps on this device and never sends to Cloud. Returns the team like `team_get`.',
		input: z.strictObject({
			invite: z
				.string()
				.min(1)
				.describe('The invite link, ex. `https://doglog.studio/cloud?invite=…`, or its `invite` code'),
		}),
		output: teamOutput,
		summary: ({ name }) => `Joined ${name}.`,
	}),
	invite_get: command({
		title: cloudCommands.invite_get.title,
		annotations: cloudCommands.invite_get.annotations,
		description: `${cloudCommands.invite_get.description} ${invitePart}`,
		input: empty,
		output: localInvite,
		summary: inviteSummary('Got your invite link.'),
	}),
	invite_create: command({
		title: cloudCommands.invite_create.title,
		annotations: cloudCommands.invite_create.annotations,
		description: `${cloudCommands.invite_create.description} ${invitePart}`,
		input: empty,
		output: localInvite,
		summary: inviteSummary('Made your invite link.'),
	}),
	storage_update: {
		...cloudCommands.storage_update,
		annotations: toolHints('edit', { idempotent: false, openWorld: true }),
	},
	file_get: command({
		title: cloudCommands.file_get.title,
		annotations: toolHints('destructive', { idempotent: false, openWorld: true }),
		webAnnotations: cloudCommands.file_get.annotations,
		description: `${cloudCommands.file_get.description} On desktop, Studio downloads it from the team's storage itself, with any kind of storage, and returns where it saved it instead (\`savedTo\`).`,
		input: cloudCommands.file_get.input.extend({ path: savePath('the file') }),
		webInput: cloudCommands.file_get.input,
		output: downloadableFile.extend({ savedTo: z.string().optional().describe('Where Studio saved it on desktop') }),
		summary: (file, input) =>
			file.savedTo === undefined ? cloudCommands.file_get.summary(file, input) : `Saved the file to ${file.savedTo}.`,
	}),
	robot_list: command({
		title: cloudCommands.robot_list.title,
		annotations: cloudCommands.robot_list.annotations,
		description:
			"List robot projects: the team's Cloud projects and the ones added on this device, each with its ID, its robots' names, and its folder. A device project's robots are drawn instead of a Cloud project's with the same names.",
		input: empty,
		output: z.object({
			projects: z.array(localRobot.pick({ projectId: true, cloud: true, robots: true, folder: true })),
		}),
		summary: ({ projects }) => `Found ${count(projects.length, 'robot project')}.`,
	}),
	robot_get: command({
		title: cloudCommands.robot_get.title,
		annotations: toolHints('read', { idempotent: true, openWorld: true }),
		description:
			"Get a robot project: its config as written, comments included, its models' paths, and any `problems` with the config. A device project's folder is read again, so changes to its files show right away. Edit a device project's config as a file, then call this.",
		input: z.strictObject({ projectId: robotProjectId }),
		output: localRobot,
		summary: robotSummary('Read'),
	}),
	robot_create: command({
		title: 'Add robot project',
		annotations: toolHints('edit', { idempotent: false, openWorld: true }),
		description:
			'Add a robot project folder on this device, with a `doglog.jsonc`, so its robots can be drawn in 3D widgets. Adding a folder again reads it again. Returns the project like `robot_get`.',
		input: z.strictObject({ path: z.string().min(1).describe('Absolute path of the project folder') }),
		output: localRobot,
		summary: robotSummary('Added'),
		platforms: ['desktop'],
	}),
	robot_update: command({
		title: cloudCommands.robot_update.title,
		annotations: toolHints('edit', { idempotent: false, openWorld: true }),
		description: `Replace a Cloud project's config, which every member's Studio then draws its robots with, or share a device project with the team. Its robots' names can't be used by another Cloud project, and a Cloud config can only reference models the project already has. Returns the project like \`robot_get\`.`,
		input: z.strictObject({
			projectId: robotProjectId,
			config: z.string().min(1).optional().describe("A Cloud project's whole config, as JSON or JSONC"),
			shared: z
				.literal(true)
				.optional()
				.describe(
					"Share a device project with the team, uploading its config and models, or upload them again when it's shared",
				),
		}),
		output: localRobot,
		summary: robotSummary('Saved'),
	}),
	robot_delete: command({
		title: cloudCommands.robot_delete.title,
		annotations: cloudCommands.robot_delete.annotations,
		description:
			"Remove a Cloud project from Cloud, so members' Studios forget it, or forget a project added on this device. No files are deleted. Use it only when the user asked.",
		input: z.strictObject({ projectId: robotProjectId }),
		summary: () => 'Removed the robot project.',
	}),

	tunable_list: command({
		title: 'List tunables',
		annotations: toolHints('read', { idempotent: true, openWorld: false }),
		description:
			'List tunables under `/Tunables`, `/Tunable`, or `/Tuning` and topics marked with `mutable: true`. Each result includes the name, type, current value, code default if available, and whether the robot accepts changes. Unlike other commands, it returns values. Needs a live connection, see `source_update`.',
		input: empty,
		output: z.object({
			tunables: z.array(
				z.object({
					name: z.string(),
					type: z.string().describe('Ex. `double` or `int[]`'),
					value: tunableValue.nullable().describe('`null` before the robot sends one'),
					default: tunableValue.optional().describe("The value in the robot's code, when the robot sends it"),
					mutable: z.boolean().describe('Whether the robot accepts changes to it'),
				}),
			),
		}),
		summary: ({ tunables }) => `The robot has ${count(tunables.length, 'tunable value')}.`,
	}),
	tunable_update: command({
		title: 'Change tunable values',
		annotations: toolHints('edit', { idempotent: false, openWorld: true }),
		description:
			"Change tunable values over a direct connection right away, all together, even while it's enabled. The robot uses them until it restarts. Use it only when the user asked. Returns each value with the one it replaced.",
		input: z.strictObject({
			values: z
				.record(tunableName, tunableValue)
				.refine((values) => Object.keys(values).length > 0, 'Pass at least one value')
				.describe('New values by entry name, ex. `{ "/Tunables/Elevator/kP": 0.5 }`'),
		}),
		output: z.object({
			changed: z.array(z.object({ name: z.string(), value: tunableValue, previous: tunableValue.nullable() })),
		}),
		summary: ({ changed }) => `Changed ${count(changed.length, 'tunable value')} on the robot.`,
	}),
};

/**
 * Every agent command by name, `<resource>_<action>`. When adding, renaming, or removing one, update
 * `docs/src/content/docs/reference/ai-agent-commands.md`.
 */
export const commands = {
	...extensionCommands,
	window_list: command({
		title: 'List windows',
		annotations: toolHints('read', { idempotent: true, openWorld: false }),
		description:
			"List open Studio windows: each one's ID, when it was last focused, the dashboard it shows, its source, and whether it's focused. Use a window's ID as the `window` input of other commands to target it, otherwise they act on the most recently focused window.",
		input: empty,
		output: z.object({
			windows: z.array(
				z.object({
					id: z.string(),
					focused: z.boolean(),
					lastFocusedAt: z.number().nullable().describe('Milliseconds since 1970'),
					dashboard: z.object({ id: z.string(), name: z.string() }).nullable().describe('The dashboard it shows'),
					source: z.string().nullable().describe('Its sources, ex. `Q12.wpilog, 10.5.81.2 (connected)`'),
				}),
			),
		}),
		// The desktop MCP server writes its own, see `mcp.rs`
		summary: ({ windows }) => `${count(windows.length, 'Studio window is', 'Studio windows are')} open.`,
		platforms: ['desktop'],
		bridge: true,
	}),
	window_update: command({
		title: 'Update window',
		annotations: toolHints('edit', { idempotent: true, openWorld: false }),
		description: 'Show a dashboard in the window, bring the window to the front, or both.',
		input: z.strictObject({
			dashboardId: dashboardId.optional().describe('The dashboard to show, from `dashboard_list`'),
			focus: z.boolean().optional().describe('Whether to bring the window to the front'),
		}),
		summary: (_result, { dashboardId: id, focus }) =>
			id === undefined
				? focus === true
					? 'Brought the window to the front.'
					: 'Changed nothing.'
				: focus === true
					? 'Showed the dashboard and brought the window to the front.'
					: 'Showed the dashboard.',
		platforms: ['desktop'],
	}),
	dashboard_list: command({
		title: 'List dashboards',
		annotations: toolHints('read', { idempotent: true, openWorld: false }),
		description:
			"List dashboards in sidebar order, with whether each is shared, whether it's locked, and which one is shown. Shared dashboards are the Cloud team's when Studio is signed in to Cloud, otherwise they're shared with everyone connected to the robot.",
		input: empty,
		output: z.object({
			dashboards: z.array(
				z.object({
					id: z.string(),
					name: z.string(),
					shared: z.boolean(),
					locked: z.boolean(),
					shown: z.boolean(),
				}),
			),
		}),
		summary: ({ dashboards }) => `Found ${count(dashboards.length, 'dashboard')}.`,
	}),
	dashboard_get: command({
		title: 'Get dashboard',
		annotations: toolHints('read', { idempotent: true, openWorld: false }),
		description:
			"Get a dashboard: its name, whether it's locked, layout, and each pane's widget, options, and bindings, with the IDs other commands take. `problems` point out what keeps a widget from showing what was meant, ex. an entry missing from the source, an entry type the widget doesn't accept, or a role that doesn't fit. Sizes are each pane or split's share of its parent split.",
		input: z.strictObject({ dashboardId }),
		output: localDashboard,
		summary: dashboardSummary('Read'),
	}),
	dashboard_capture: command({
		title: 'Save dashboard image',
		annotations: toolHints('destructive', { idempotent: false, openWorld: true }),
		description:
			"Save a PNG image of a dashboard, or one of its panes, as the user would copy it: with the window's theme, sizes, and timeline cursor, and the timeline below a whole dashboard. Shows the dashboard, restoring the window if it's minimized, and waits for its widgets to load first. Returns the image's path, open it to check that widgets look as meant.",
		input: z.strictObject({
			dashboardId,
			paneId: paneId.optional().describe('Only this pane. Left out, the whole dashboard.'),
			path: savePath('the PNG'),
		}),
		output: savedFile,
		summary: ({ path }) => `Saved the image to ${path}.`,
		platforms: ['desktop'],
		capture: true,
	}),
	dashboard_record: command({
		title: 'Record dashboard video',
		annotations: toolHints('destructive', { idempotent: false, openWorld: true }),
		description:
			"Save an MP4 video of a dashboard from `start` to `end`, the same video Export video saves: 30 frames a second at the source's original timing, with the window's theme and sizes, and the timeline below. Shows the dashboard in video export mode while it saves, where the user sees its progress and can cancel, then returns the window to how it was. Saving can take about as long as the video. Returns the video's path.",
		input: z.strictObject({
			dashboardId,
			start: sourceTime,
			end: sourceTime.describe(`${sourceTime.description} After \`start\`.`),
			path: savePath('the MP4'),
		}),
		output: savedFile,
		summary: ({ path }) => `Saved the video to ${path}.`,
		platforms: ['desktop'],
		capture: true,
	}),
	dashboard_create: command({
		title: 'Create dashboard',
		annotations: toolHints('edit', { idempotent: false, openWorld: false }),
		description: `Create a dashboard at the top of the list and show it, optionally with a whole layout of panes, widgets, and bindings. An invalid layout creates nothing. At most 4 panes fit side by side, or stacked. ${dashboardReturns}`,
		input: z.strictObject({
			name: z.string().optional().describe("Left out, a name is suggested from the dashboard's contents"),
			layout: layoutSchema.optional().describe('Left out, the dashboard has one empty pane'),
		}),
		output: localDashboard,
		summary: dashboardSummary('Created'),
	}),
	dashboard_update: command({
		title: 'Update dashboard',
		annotations: toolHints('destructive', { idempotent: false, openWorld: false }),
		description: `Rename, lock or unlock a dashboard, or share it or stop sharing it, see \`dashboard_list\`. Stopping sharing deletes it for everyone else and gives it a new ID. ${dashboardReturns}`,
		input: z.strictObject({
			dashboardId,
			name: z.string().optional().describe('A blank name goes back to suggesting one from its contents'),
			locked: z
				.boolean()
				.optional()
				.describe(
					"A locked dashboard's name, panes, widgets, options, and bindings can't change, for everyone it's shared with. Only unlock it when the user asked for an edit that needs it.",
				),
			shared: z.boolean().optional().describe('Whether to share this dashboard with the team'),
		}),
		output: localDashboard,
		summary: dashboardSummary('Updated'),
	}),
	dashboard_delete: command({
		title: 'Close dashboard',
		annotations: toolHints('destructive', { idempotent: true, openWorld: false }),
		description:
			'Close a dashboard, like the user closing it. The user can reopen it. Closing a shared dashboard deletes it for everyone.',
		input: z.strictObject({ dashboardId }),
		summary: () => 'Closed the dashboard.',
	}),
	dashboard_duplicate: command({
		title: 'Duplicate dashboard',
		annotations: toolHints('edit', { idempotent: false, openWorld: false }),
		description: `Copy a dashboard, the copy goes right below it and is shown. ${dashboardReturns}`,
		input: z.strictObject({ dashboardId }),
		output: localDashboard,
		summary: dashboardSummary('Created the copy'),
	}),
	dashboard_combine: command({
		title: 'Combine dashboards',
		annotations: toolHints('destructive', { idempotent: false, openWorld: false }),
		description: `Put dashboards' panes side by side in the first of them, in order, close the others, and show it. Fails when more than 4 panes would be side by side. ${dashboardReturns}`,
		input: z.strictObject({
			dashboardIds: z.array(z.string()).min(2).describe('Dashboard IDs, from `dashboard_list`'),
		}),
		output: localDashboard,
		summary: dashboardSummary('Combined them into'),
	}),
	pane_create: command({
		title: 'Add pane',
		annotations: toolHints('edit', { idempotent: false, openWorld: false }),
		description: `Split a pane to add one after it (to its right, or below it), optionally showing a widget. At most 4 panes fit side by side, or stacked. Returns the new pane's ID and the dashboard like \`dashboard_get\`.`,
		input: z.strictObject({
			dashboardId,
			paneId: paneId.describe('The pane to split, from `dashboard_get`'),
			direction: direction
				.optional()
				.describe(
					"`row` adds the pane to the right, `column` below. Left out, it splits along the pane's longer side, as when the user adds a widget.",
				),
			widget: widgetWithBindings.optional().describe('Left out, the new pane is empty'),
		}),
		output: z.object({ paneId: z.string(), dashboard: localDashboard }),
		summary: ({ paneId: id, dashboard }) => dashboardSummary(`Added pane ${id} to`)(dashboard),
	}),
	pane_update: command({
		title: 'Update pane',
		annotations: toolHints('destructive', { idempotent: true, openWorld: false }),
		description: `Change a pane's widget, its options, or the pane's size. Changing the widget type keeps the bindings the new type accepts, like the user changing it. ${dashboardReturns}`,
		input: z.strictObject({
			dashboardId,
			paneId,
			widget: widgetSchema(false)
				.nullable()
				.optional()
				.describe(
					'The widget type and options to pick. `null` empties the pane. Bindings are changed with `binding_*`.',
				),
			size: size.optional(),
		}),
		output: localDashboard,
		summary: dashboardSummary('Updated the pane in'),
	}),
	pane_move: command({
		title: 'Move pane',
		annotations: toolHints('edit', { idempotent: false, openWorld: false }),
		description: `Move a pane beside another pane of the same dashboard. The panes around its old place take its space. ${dashboardReturns}`,
		input: z.strictObject({
			dashboardId,
			paneId,
			targetPaneId: z.string().describe('The pane to put it beside, from `dashboard_get`'),
			side: z.enum(['left', 'right', 'top', 'bottom']).describe('Which side of the target pane it goes on'),
		}),
		output: localDashboard,
		summary: dashboardSummary('Moved the pane in'),
	}),
	pane_delete: command({
		title: 'Remove pane',
		annotations: toolHints('destructive', { idempotent: true, openWorld: false }),
		description: `Remove a pane, the panes beside it take its space. Removing the only pane leaves an empty pane. ${dashboardReturns}`,
		input: z.strictObject({ dashboardId, paneId }),
		output: localDashboard,
		summary: dashboardSummary('Removed the pane from'),
	}),
	binding_create: command({
		title: 'Bind entries to widget',
		annotations: toolHints('edit', { idempotent: false, openWorld: false }),
		description: `Bind entries to a pane's widget by name, after its other bindings. An entry can be bound more than once, ex. to show it two ways. Returns the new bindings' IDs and the dashboard like \`dashboard_get\`.`,
		input: z.strictObject({
			dashboardId,
			paneId,
			bindings: z
				.array(
					z.strictObject({
						entry: entryName,
						role: z
							.string()
							.optional()
							.describe(
								"How the widget shows the entry, one of the widget type's roles (see `dashboard_create`). Left out, it's inferred as when the user drops the entry on the widget.",
							),
						color: color.optional(),
						hidden: hidden.optional(),
						ghost: ghost.optional(),
					}),
				)
				.min(1)
				.describe('Entries to append to the widget in the order given'),
		}),
		output: z.object({ bindingIds: z.array(z.string()), dashboard: localDashboard }),
		summary: ({ bindingIds, dashboard }) =>
			dashboardSummary(`Bound ${count(bindingIds.length, 'entry', 'entries')} in`)(dashboard),
	}),
	binding_update: command({
		title: 'Update binding',
		annotations: toolHints('edit', { idempotent: true, openWorld: false }),
		description: `Change a binding's role, color, hidden state, ghost state, robot, or connections. ${dashboardReturns}`,
		input: z.strictObject({
			dashboardId,
			bindingId,
			role: z.string().optional().describe("One of the widget type's roles that fits the entry"),
			color: color.nullable().optional().describe(`${color.description} \`null\` lets the widget pick again.`),
			hidden: hidden.optional(),
			ghost: ghost.optional(),
			robot: robot.nullable().optional().describe(`${robot.description}. \`null\` uses the first robot's again.`),
			connectedFrom: z
				.array(z.string())
				.optional()
				.describe(
					'IDs of the bindings in the same field widget to draw lines from, replacing the current ones. Each must be a single robot, ghost, or point.',
				),
		}),
		output: localDashboard,
		summary: dashboardSummary('Updated the binding in'),
	}),
	binding_delete: command({
		title: 'Remove binding',
		annotations: toolHints('destructive', { idempotent: true, openWorld: false }),
		description: `Unbind an entry from its widget. ${dashboardReturns}`,
		input: z.strictObject({ dashboardId, bindingId }),
		output: localDashboard,
		summary: dashboardSummary('Removed the binding from'),
	}),
	entry_list: command({
		title: 'List log entries',
		annotations: toolHints('read', { idempotent: true, openWorld: false }),
		description:
			"List the entries of every visible source, each once, with each one's name, type, kind, and metadata (ex. its unit). Never returns values.",
		input: z.strictObject({
			name: z.string().optional().describe('Only entries whose name contains this, ignoring case'),
			kind: z
				.enum(entryKinds)
				.optional()
				.describe("Only entries of this kind. `unsupported` entries can't be shown by widgets."),
		}),
		output: z.object({
			entries: z.array(
				z.object({
					name: z.string(),
					type: z.string(),
					kind: z.enum(entryKinds),
					metadata: z.record(z.string(), z.unknown()),
				}),
			),
		}),
		summary: ({ entries }) => `Found ${count(entries.length, 'entry', 'entries')}.`,
	}),
	computed_list: command({
		title: 'List computed entries',
		annotations: toolHints('read', { idempotent: true, openWorld: false }),
		description:
			"List the computed entries a dashboard defines: each one's name, formula, and output unit. Every visible source calculates the shown dashboard's computed entries from its own entries, like logged ones, so widgets can show them. Formulas logged by robot code aren't listed here, they're entries with `type` `formula`, or the struct they make, ex. `struct:Pose2d`, in `entry_list`.",
		input: z.strictObject({ dashboardId }),
		output: z.object({
			entries: z.array(z.object({ name: z.string(), formula: z.string(), unit: z.string().nullable() })),
		}),
		summary: ({ entries }) => `The dashboard defines ${count(entries.length, 'computed entry', 'computed entries')}.`,
	}),
	computed_check: command({
		title: 'Check computed entry',
		annotations: toolHints('read', { idempotent: true, openWorld: false }),
		description: `Check a computed entry without saving it, see the formula language in \`computed_set\`. Returns \`errors\`, which stop it from being saved, and for each visible source its inputs (the entry each path resolves to, \`null\` when missing), result type and unit, problems, and its value at 5 times spread across when the robot was enabled (or across the source when it never was). Each problem has a \`code\`, a \`message\`, and its \`from\`/\`to\` offsets and \`text\` in the formula.`,
		input: z.strictObject({ dashboardId, ...computedInput }),
		output: computedCheck,
		summary: ({ errors, sources }, { name }) =>
			errors.length > 0
				? `\`${name}\` has ${count(errors.length, 'error')} that would stop it from being saved.`
				: `\`${name}\` checks out${sources.some(({ problems }) => problems.length > 0) ? ', with problems in some sources' : ''}.`,
	}),
	computed_set: command({
		title: 'Save computed entry',
		annotations: toolHints('edit', { idempotent: false, openWorld: false }),
		description: `Add or replace one of a dashboard's computed entries, as an undo step the user can undo. Fails with the problems when the formula doesn't parse or check, saves with \`warnings\` when inputs are missing from a source. Returns the check like \`computed_check\`.

Formulas combine numeric and true/false entries. The result can also be a struct widgets take like a logged one, made from its fields by calling its type on the last line, ex. \`Pose2d(Drive.X, Drive.Y, Drive.Heading[deg])\`. Write entries as dotted paths when each part is a plain name (\`Drive.Speed\` is \`/Drive/Speed\`) and in backticks otherwise (\`\` \`/Drive/Speed (m/s)\` \`\`). Paths are also looked for under the computed entry's folders, ex. \`/Telemetry\`. A unit in brackets after an entry or number reads it in that unit, ex. \`Arm.Angle[deg]\` or \`2[in]\`, and units are converted automatically. Operators: \`+ - * / % ^\`, comparisons \`< <= > >= == !=\` and \`x in [a, b]\`, \`&& || !\` (or \`and or not\`), and \`condition ? a : b\`, which only uses the chosen value. Earlier lines can name values, ex. \`v = Drive.Speed\` then \`abs(v)\`. Functions: ${functionList}.`,
		input: z.strictObject({ dashboardId, ...computedInput }),
		output: computedCheck.extend({
			warnings: z.array(z.string()).describe('Problems it was saved with, ex. inputs missing from a source'),
		}),
		summary: ({ warnings }, { name }) =>
			`Saved \`${name}\`${warnings.length > 0 ? ` with ${count(warnings.length, 'warning')}` : ''}.`,
	}),
	computed_delete: command({
		title: 'Delete computed entry',
		annotations: toolHints('destructive', { idempotent: true, openWorld: false }),
		description: "Delete one of a dashboard's computed entries, as an undo step the user can undo.",
		input: z.strictObject({ dashboardId, name: computedName }),
		summary: (_result, { name }) => `Deleted \`${name}\`.`,
	}),
	relay_list: command({
		title: 'List Relay robots',
		annotations: toolHints('read', { idempotent: true, openWorld: false }),
		description:
			"List the Cloud team's linked robots and their Relay status. Pass an available or offline robot's ID to `source_update` as `relayId`.",
		input: empty,
		output: z.object({
			robots: z.array(
				z.object({ id: z.string(), name: z.string(), status: z.enum(['Available', 'Offline', 'Disabled']) }),
			),
		}),
		summary: ({ robots }) => `Found ${count(robots.length, 'linked robot')}.`,
	}),
	source_get: command({
		title: 'List data sources',
		annotations: toolHints('read', { idempotent: true, openWorld: false }),
		description:
			"List the window's sources in order: the live connection to the robot or simulator first, then log files, each with its ID, status, how many entries it has, whether it's visible, and whether it's the time base, the top visible source whose clock times are in. Widgets show every visible source at once.",
		input: empty,
		output: describedSources,
		summary: sourcesSummary,
	}),
	source_update: command({
		title: 'Update data sources',
		annotations: toolHints('edit', { idempotent: false, openWorld: true }),
		description:
			'Pass one of `path`, `url`, or `runId` to add logs, or `relayId` from `relay_list` to start a read-only remote session. Relay returns immediately and waits for a teammate if offline. Check progress with `source_get`. Pass `host`, `port`, or both to watch a simulator without taking control. With no arguments, connect locally using `robotTarget`, falling back to the simulator.',
		input: z.strictObject({
			path: z.string().min(1).optional().describe('Absolute path of a WPILOG or REVLOG file to open.'),
			url: z
				.string()
				.min(1)
				.optional()
				.describe('HTTP(S) URL of a .wpilog, .wpilogxz, or .revlog file to download and open.'),
			runId,
			relayId,
			...simulatorFields,
		}),
		webInput: z.strictObject({
			url: z
				.string()
				.min(1)
				.optional()
				.describe('HTTP(S) URL of a .wpilog, .wpilogxz, or .revlog file to download and open.'),
			runId,
			relayId,
			...simulatorFields,
		}),
		output: describedSources,
		summary: sourcesSummary,
	}),
	source_delete: command({
		title: 'Close data sources',
		annotations: toolHints('destructive', { idempotent: true, openWorld: false }),
		description: 'Close a source by its ID from `source_get`, or every source when the ID is left out.',
		input: z.strictObject({
			id: z.string().min(1).optional().describe('ID of the source to close, from `source_get`.'),
		}),
		summary: (_result, { id }) => (id === undefined ? 'Closed every source.' : 'Closed the source.'),
	}),
	source_export: command({
		title: 'Export live log',
		annotations: toolHints('destructive', { idempotent: false, openWorld: true }),
		description:
			"Save everything the live session received as a WPILOG file, to read with wpilog-parser, whether or not the live session is shown. Its times are on the robot's clock, so they line up with the robot's own logs but not `timeline_get`. Returns the file's path.",
		input: z.strictObject({
			path: savePath('the file'),
		}),
		output: savedFile,
		summary: ({ path }) => `Saved the live session to ${path}.`,
		platforms: ['desktop'],
	}),
	timeline_get: command({
		title: 'Get timeline',
		annotations: toolHints('read', { idempotent: true, openWorld: false }),
		description:
			"Get the timeline cursor and the visible sources' time range, in seconds on the time base's clock (see `source_get`): a log's timestamps (microseconds, as wpilog-parser reads them) divided by 1,000,000. Studio shows times relative to `start`.",
		input: empty,
		output: describedTimeline,
		summary: timelineSummary,
	}),
	timeline_update: command({
		title: 'Move timeline cursor',
		annotations: toolHints('edit', { idempotent: true, openWorld: false }),
		description:
			"Move the timeline cursor so the user's dashboards show that moment. Stops following live data. Returns the timeline like `timeline_get`.",
		input: z.strictObject({
			time: sourceTime,
		}),
		output: describedTimeline,
		summary: timelineSummary,
	}),
	settings_get: command({
		title: 'Get settings',
		annotations: toolHints('read', { idempotent: true, openWorld: false }),
		description: "Get the settings from Studio's Settings page.",
		input: empty,
		output: describedSettings,
		summary: () => "Read Studio's settings.",
	}),
	settings_update: command({
		title: 'Update settings',
		annotations: toolHints('edit', { idempotent: true, openWorld: false }),
		description: "Change settings from Studio's Settings page. Returns every setting like `settings_get`.",
		input: settingsSchema,
		output: describedSettings,
		summary: (_result, changes) =>
			`Changed ${count(Object.values(changes).filter((value) => value !== undefined).length, 'setting')}.`,
	}),
	...localCloudCommands,
} as const;

type CommandName = keyof typeof commands;

type CommandResult<Definition> = Definition extends { output?: infer Schema }
	? [Schema] extends [undefined]
		? void
		: z.input<NonNullable<Schema> & z.ZodObject>
	: never;

/**
 * What each command does with its validated input, returning what its output lists. `window_list` is answered by the
 * desktop MCP server, which knows every window.
 */
export type Handlers = {
	[Name in Exclude<CommandName, 'window_list'>]: (
		input: z.output<(typeof commands)[Name]['input']>,
	) => CommandResult<(typeof commands)[Name]> | Promise<CommandResult<(typeof commands)[Name]>>;
};

const definitions: Readonly<Record<string, CommandDefinition>> = commands;

/** The commands offered on a platform, with the input they take there */
export function platformCommands(platform: AgentPlatform) {
	return Object.entries(definitions).flatMap(([name, definition]) =>
		definition.platforms === undefined || definition.platforms.includes(platform)
			? [
					{
						name,
						title: definition.title,
						description: definition.description,
						annotations: (platform === 'web' ? definition.webAnnotations : undefined) ?? definition.annotations,
						input: (platform === 'web' ? definition.webInput : undefined) ?? definition.input,
						output: definition.output,
						summary: definition.summary.bind(definition),
						bridge: definition.bridge === true,
						capture: definition.capture === true,
					},
				]
			: [],
	);
}

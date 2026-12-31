// The Cloud dashboard commands of Cloud's hosted MCP server, see the cloud-mcp spec. Convex offers them, see
// `cloud/convex/mcp.ts`, and this Worker runs them, see `./dashboards.ts`. They take the same inputs as Studio's agent
// commands, so an agent that knows one knows the other. Relative imports only, since Convex bundles this too.
import * as z from 'zod';
import { commands } from '@doglog/dashboards/agent/commands';
import {
	type CommandDefinition,
	command,
	count,
	dashboardSummary,
	describedDashboard,
} from '@doglog/dashboards/agent/schemas';

const returnsDashboard = 'Returns the dashboard like `dashboard_get`.';
const noLogs =
	"Bindings aren't checked against the team's logs, and roles left out are inferred once a member opens the dashboard in Studio.";

export type DashboardCommand = CommandDefinition & {
	/** Only reads, see the MCP tool annotations */
	readOnly?: true;
	/** Closes a dashboard, which a member can reopen */
	destructive?: true;
};

/** A Studio command with Cloud's dashboard as its result */
function withCloudDashboard<Input extends z.ZodObject>(
	{ title, description, input }: Pick<CommandDefinition<Input>, 'title' | 'description' | 'input'>,
	action: string,
) {
	return command({ title, description, input, output: describedDashboard, summary: dashboardSummary(action) });
}

export const dashboardCommands = {
	dashboard_list: {
		...command({
			title: commands.dashboard_list.title,
			description:
				"List the team's Cloud dashboards, each with its ID, name, and whether it's locked. Every member sees and edits the same ones in Studio's Shared section.",
			input: z.strictObject({}),
			output: z.object({
				dashboards: z.array(z.object({ id: z.string(), name: z.string(), locked: z.boolean() })),
			}),
			summary: ({ dashboards }) => `The team has ${count(dashboards.length, 'Cloud dashboard')}.`,
		}),
		readOnly: true,
	},
	dashboard_get: {
		...withCloudDashboard(
			{
				title: commands.dashboard_get.title,
				description: `Get a Cloud dashboard: its name, whether it's locked, layout, and each pane's widget, options, and bindings, with the IDs other commands take. Sizes are each pane or split's share of its parent split. ${noLogs}`,
				input: commands.dashboard_get.input,
			},
			'Read',
		),
		readOnly: true,
	},
	dashboard_create: withCloudDashboard(
		{
			title: commands.dashboard_create.title,
			description: `Create a Cloud dashboard for the whole team, optionally with a whole layout of panes, widgets, and bindings. An invalid layout creates nothing. At most 4 panes fit side by side, or stacked. ${returnsDashboard}`,
			input: commands.dashboard_create.input,
		},
		'Created',
	),
	dashboard_update: withCloudDashboard(
		{
			title: commands.dashboard_update.title,
			description: `Rename a Cloud dashboard, or lock or unlock it, for the whole team. ${returnsDashboard}`,
			input: commands.dashboard_update.input.omit({ shared: true }),
		},
		'Updated',
	),
	dashboard_delete: {
		...command({
			title: commands.dashboard_delete.title,
			description:
				'Close a Cloud dashboard for the whole team, like a member closing it. Use it only when the user asked to remove the dashboard.',
			input: commands.dashboard_delete.input,
			summary: () => 'Closed the dashboard for the team. A member can reopen it in Studio.',
		}),
		destructive: true,
	},
	dashboard_duplicate: withCloudDashboard(
		{
			title: commands.dashboard_duplicate.title,
			description: `Copy a Cloud dashboard for the team, with its notes and computed entries. ${returnsDashboard}`,
			input: commands.dashboard_duplicate.input,
		},
		'Created the copy',
	),
	dashboard_combine: {
		...withCloudDashboard(
			{
				title: commands.dashboard_combine.title,
				description: `Put Cloud dashboards' panes side by side in the first of them, in order, and close the others for the team. Fails when more than 4 panes would be side by side. ${returnsDashboard}`,
				input: commands.dashboard_combine.input,
			},
			'Combined them into',
		),
		destructive: true,
	},
	pane_create: command({
		title: commands.pane_create.title,
		description: commands.pane_create.description,
		input: commands.pane_create.input,
		output: z.object({ paneId: z.string(), dashboard: describedDashboard }),
		summary: ({ paneId, dashboard }) => dashboardSummary(`Added pane ${paneId} to`)(dashboard),
	}),
	pane_update: withCloudDashboard(commands.pane_update, 'Updated the pane in'),
	pane_move: withCloudDashboard(commands.pane_move, 'Moved the pane in'),
	pane_delete: withCloudDashboard(commands.pane_delete, 'Removed the pane from'),
	binding_create: command({
		title: commands.binding_create.title,
		description: commands.binding_create.description,
		input: commands.binding_create.input,
		output: z.object({ bindingIds: z.array(z.string()), dashboard: describedDashboard }),
		summary: ({ bindingIds, dashboard }) =>
			dashboardSummary(`Bound ${count(bindingIds.length, 'entry', 'entries')} in`)(dashboard),
	}),
	binding_update: withCloudDashboard(commands.binding_update, 'Updated the binding in'),
	binding_delete: withCloudDashboard(commands.binding_delete, 'Removed the binding from'),
} satisfies Record<string, DashboardCommand>;

export type DashboardCommandName = keyof typeof dashboardCommands;

export function isDashboardCommand(name: string): name is DashboardCommandName {
	return Object.hasOwn(dashboardCommands, name);
}

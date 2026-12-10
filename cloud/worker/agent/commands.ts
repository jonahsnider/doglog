// The Cloud dashboard commands of Cloud's hosted MCP server, see the cloud-mcp spec. Convex offers them, see
// `cloud/convex/mcp.ts`, and this Worker runs them, see `./dashboards.ts`. They take the same inputs as Studio's agent
// commands, so an agent that knows one knows the other. Relative imports only, since Convex bundles this too.
import * as z from 'zod';
import { commands } from '../../../studio/src/agent/commands.ts';
import { describedDashboard } from '../../../studio/src/agent/schemas.ts';

const returnsDashboard = 'Returns the dashboard like `dashboard_get`.';
const noLogs =
	"Bindings aren't checked against the team's logs, and roles left out are inferred once a member opens the dashboard in Studio.";

type DashboardCommand = {
	description: string;
	input: z.ZodObject;
	/** What it returns, left out when it returns nothing */
	output?: z.ZodObject;
	/** Only reads, see the MCP tool annotations */
	readOnly?: true;
	/** Closes a dashboard, which a member can reopen */
	destructive?: true;
};

export const dashboardCommands = {
	dashboard_list: {
		description:
			"List the team's Cloud dashboards, each with its ID, name, and whether it's locked. Every member sees and edits the same ones in Studio's Shared section.",
		input: z.strictObject({}),
		output: z.object({
			dashboards: z.array(z.object({ id: z.string(), name: z.string(), locked: z.boolean() })),
		}),
		readOnly: true,
	},
	dashboard_get: {
		description: `Get a Cloud dashboard: its name, whether it's locked, layout, and each pane's widget, options, and bindings, with the IDs other commands take. Sizes are each pane or split's share of its parent split. ${noLogs}`,
		input: commands.dashboard_get.input,
		output: describedDashboard,
		readOnly: true,
	},
	dashboard_create: {
		description: `Create a Cloud dashboard for the whole team, optionally with a whole layout of panes, widgets, and bindings. An invalid layout creates nothing. At most 4 panes fit side by side, or stacked. ${returnsDashboard}`,
		input: commands.dashboard_create.input,
		output: describedDashboard,
	},
	dashboard_update: {
		description: `Rename a Cloud dashboard, or lock or unlock it, for the whole team. ${returnsDashboard}`,
		input: commands.dashboard_update.input.omit({ shared: true }),
		output: describedDashboard,
	},
	dashboard_delete: {
		description:
			'Close a Cloud dashboard for the whole team, like a member closing it. Use it only when the user asked to remove the dashboard.',
		input: commands.dashboard_delete.input,
		destructive: true,
	},
	dashboard_duplicate: {
		description: `Copy a Cloud dashboard for the team, with its notes and computed entries. ${returnsDashboard}`,
		input: commands.dashboard_duplicate.input,
		output: describedDashboard,
	},
	dashboard_combine: {
		description: `Put Cloud dashboards' panes side by side in the first of them, in order, and close the others for the team. Fails when more than 4 panes would be side by side. ${returnsDashboard}`,
		input: commands.dashboard_combine.input,
		output: describedDashboard,
		destructive: true,
	},
	pane_create: {
		...commands.pane_create,
		output: z.object({ paneId: z.string(), dashboard: describedDashboard }),
	},
	pane_update: { ...commands.pane_update, output: describedDashboard },
	pane_move: { ...commands.pane_move, output: describedDashboard },
	pane_delete: { ...commands.pane_delete, output: describedDashboard },
	binding_create: {
		...commands.binding_create,
		output: z.object({ bindingIds: z.array(z.string()), dashboard: describedDashboard }),
	},
	binding_update: { ...commands.binding_update, output: describedDashboard },
	binding_delete: { ...commands.binding_delete, output: describedDashboard },
} as const satisfies Record<string, DashboardCommand>;

export type DashboardCommandName = keyof typeof dashboardCommands;

export function isDashboardCommand(name: string): name is DashboardCommandName {
	return Object.hasOwn(dashboardCommands, name);
}

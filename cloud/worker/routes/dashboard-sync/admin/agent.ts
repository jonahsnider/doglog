import { defineHandler } from 'void';
import { isDashboardCommand } from '../../../agent/commands';
import { runDashboardCommand } from '../../../agent/dashboards';
import { adminApi } from '../../../dashboard-sync/admin-api';
import DashboardSync, { dashboardObjectName } from '../../../durable-objects/dashboard-sync';

const refusals = {
	stale: "The team's end-to-end encryption changed. Try again.",
	rotating: "An admin is changing the team's end-to-end encryption. Try again in a minute.",
	invalid: 'The change is too big to save.',
};

class Refused extends Error {}

export const POST = defineHandler.withValidator({ body: adminApi.agent.body })(async (_c, { body }) => {
	const { teamId, epoch, issued, command } = body;
	if (!isDashboardCommand(command)) {
		return { error: `There's no \`${command}\` command.` };
	}
	const object = (dashboardId: string) => DashboardSync.get(dashboardObjectName(teamId, dashboardId));
	try {
		return await runDashboardCommand(
			{
				read: async (dashboardId) => {
					const read = await object(dashboardId).agentRead(epoch, issued);
					if ('refused' in read) {
						throw new Refused(refusals[read.refused]);
					}
					return read.updates;
				},
				append: async (dashboardId, update) => {
					const { refused } = await object(dashboardId).agentAppend(epoch, issued, update);
					if (refused) {
						throw new Refused(refusals[refused]);
					}
				},
			},
			{ ...body, command },
		);
	} catch (error) {
		if (error instanceof Refused) {
			return { error: error.message };
		}
		throw error;
	}
});

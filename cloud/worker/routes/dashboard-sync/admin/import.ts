import { defineHandler } from 'void';
import { adminApi } from '../../../dashboard-sync/admin-api';
import DashboardSync, { dashboardObjectName } from '../../../durable-objects/dashboard-sync';

export const POST = defineHandler.withValidator({ body: adminApi.import.body })(
	async (_c, { body: { teamId, dashboardId, epoch, updates } }) => ({
		imported: await DashboardSync.get(dashboardObjectName(teamId, dashboardId)).importUpdates(epoch, updates),
	}),
);

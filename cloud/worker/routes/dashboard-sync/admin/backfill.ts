import { defineHandler } from 'void';
import { adminApi } from '../../../dashboard-sync/admin-api';
import DashboardSync from '../../../durable-objects/dashboard-sync';

export const POST = defineHandler.withValidator({ body: adminApi.backfill.body })(
	async (_c, { body: { teamId, dashboardId, epoch, apply } }) => ({
		complete: await DashboardSync.get(teamId).backfill(teamId, dashboardId, epoch, apply),
	}),
);

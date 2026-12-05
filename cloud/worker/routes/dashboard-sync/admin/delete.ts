import { defineHandler } from 'void';
import { adminApi } from '../../../dashboard-sync/admin-api';
import DashboardSync, { dashboardObjectName } from '../../../durable-objects/dashboard-sync';

export const POST = defineHandler.withValidator({ body: adminApi.delete.body })(async (
	_c,
	{ body: { teamId, dashboardIds, before } },
) => {
	await Promise.all(
		dashboardIds.map((id) => DashboardSync.get(dashboardObjectName(teamId, id)).deleteDashboard(before)),
	);
	return { ok: true } as const;
});

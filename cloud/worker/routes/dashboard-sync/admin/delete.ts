import { defineHandler } from 'void';
import { adminApi } from '../../../dashboard-sync/admin-api';
import DashboardSync from '../../../durable-objects/dashboard-sync';

export const POST = defineHandler.withValidator({ body: adminApi.delete.body })(async (
	_c,
	{ body: { teamId, before } },
) => {
	await DashboardSync.get(teamId).deleteTeam(before);
	return { ok: true } as const;
});

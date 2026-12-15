import { defineHandler } from 'void';
import { adminApi } from '../../../dashboard-sync/admin-api';
import DashboardSync, { dashboardObjectName } from '../../../durable-objects/dashboard-sync';

export const POST = defineHandler.withValidator({ body: adminApi.revoke.body })(async (
	_c,
	{ body: { teamId, dashboardIds, membershipId } },
) => {
	await DashboardSync.get(teamId).revoke(membershipId);
	// During rollout, preexisting dashboard objects can still have legacy clients.
	await Promise.all(dashboardIds.map((id) => DashboardSync.get(dashboardObjectName(teamId, id)).revoke(membershipId)));
	return { ok: true } as const;
});

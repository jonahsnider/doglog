import { defineHandler } from 'void';
import { adminApi } from '../../../dashboard-sync/admin-api';
import DashboardSync from '../../../durable-objects/dashboard-sync';

export const POST = defineHandler.withValidator({ body: adminApi.revoke.body })(async (
	_c,
	{ body: { teamId, membershipId } },
) => {
	await DashboardSync.get(teamId).revoke(membershipId);
	return { ok: true } as const;
});

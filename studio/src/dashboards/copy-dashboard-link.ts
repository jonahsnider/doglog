import { currentCloudScope } from '@/cloud/session';
import { type Dashboard, getSharing } from '@/dashboards/dashboards';
import { copyStudioLink } from '@/lib/studio-links';

export function canCopyDashboardLink({ id, shared }: Dashboard): boolean {
	if (!shared) {
		return false;
	}
	const { scope, deletedAt } = getSharing(id);
	return scope !== undefined && scope === currentCloudScope() && deletedAt === undefined;
}

export async function copyDashboardLink(dashboard: Dashboard): Promise<void> {
	if (!canCopyDashboardLink(dashboard)) {
		return;
	}
	await copyStudioLink(`/shared/${dashboard.id}`, 'Copied dashboard URL', 'Couldn’t copy dashboard link');
}

import { IconButton } from '@astryxdesign/core/IconButton';
import LockIcon from 'lucide-react/icons/lock';
import { lockDashboards } from '@/dashboards/dashboards';

/**
 * A locked dashboard's lock at the end of its row, which unlocks it. Only shown on the open dashboard's row and while the
 * row is hovered or focused, see `sidebar-ui.css`.
 */
export function DashboardLock({ dashboardId, active }: { dashboardId: string; active: boolean }) {
	return (
		<div data-sidebar="menu-lock" data-active={active ? '' : undefined}>
			<IconButton
				label="Unlock dashboard"
				tooltip="Unlock dashboard"
				icon={<LockIcon aria-hidden />}
				variant="ghost"
				size="sm"
				onClick={() => lockDashboards([dashboardId], false)}
			/>
		</div>
	);
}

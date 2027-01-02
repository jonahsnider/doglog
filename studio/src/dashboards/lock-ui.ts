// How the UI treats locked dashboards, see the dashboards spec
import { useEditableDashboards } from '@/embed/options';
import { createContext } from 'react';
import { toastManager } from '@/components/toast';
import { type Dashboard, lockDashboards } from '@/dashboards/dashboards';

export function useDashboardLocked(dashboard: Dashboard): boolean {
	return !useEditableDashboards() || dashboard.locked === true;
}

/** Whether the dashboard showing a pane is locked, so it leaves out controls that would edit it */
export const DashboardLockedContext = createContext(false);

const lockedToastId = 'dashboard-locked';

/** Tell the user an edit was blocked because the dashboard is locked, offering to unlock it */
export function showLockedToast(id: string): void {
	toastManager.update(lockedToastId, {
		type: 'warning',
		title: 'Dashboard is locked',
		actionProps: { children: 'Unlock', onClick: () => lockDashboards([id], false) },
	});
}

export function closeLockedToast(): void {
	toastManager.close(lockedToastId);
}

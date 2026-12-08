// How the UI treats locked dashboards, see the dashboards spec
import { createContext } from 'react';
import { toastManager } from '@/components/toast';
import { lockDashboards } from '@/dashboards/dashboards';

/** Whether the dashboard showing a pane is locked, so it leaves out controls that would edit it */
export const DashboardLockedContext = createContext(false);

/** Tell the user an edit was blocked because the dashboard is locked, offering to unlock it */
export function showLockedToast(id: string): void {
	toastManager.add({
		type: 'warning',
		title: 'Dashboard is locked',
		actionProps: { children: 'Unlock', onClick: () => lockDashboards([id], false) },
	});
}

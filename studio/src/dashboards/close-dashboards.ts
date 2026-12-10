import { createAtom } from '@tanstack/store';
import { canDeleteDashboards, deleteDashboards, getDashboard } from '@/dashboards/dashboards';
import { dashboardName } from '@doglog/dashboards/dashboards/label';

type CloseRequest = { ids: readonly string[]; title: string; description: string; actionLabel: string };

/**
 * Dashboards waiting for the user to confirm closing them, kept apart from the dialog so commands can open it. Stays
 * set after closing the dialog, so its text doesn't change while it animates out.
 */
export const closeRequestStore = createAtom<{ open: boolean; request?: CloseRequest }>({ open: false });

/** Close dashboards the user chose to close, asking first when shared ones would close for everyone */
export function closeDashboards(ids: readonly string[]): void {
	const shared = ids.flatMap((id) => {
		const dashboard = getDashboard(id);
		return dashboard?.shared === true ? [dashboardName(dashboard)] : [];
	});
	if (shared.length === 0) {
		deleteDashboards(ids);
		return;
	}
	if (!canDeleteDashboards(ids)) {
		return;
	}

	const single = ids.length === 1;
	// Reopening is limited to the closed dashboards this device remembers, see `reopenClosedDashboards()`
	let description = `${shared.length} of these dashboards are shared with your team. Closing them closes them for everyone, and only you can reopen them, from this device.`;
	if (single) {
		description = 'This dashboard is shared with your team. Only you can reopen it for everyone, from this device.';
	} else if (shared.length === ids.length) {
		description =
			'These dashboards are shared with your team. Closing them closes them for everyone, and only you can reopen them, from this device.';
	} else if (shared.length === 1) {
		description = `${shared[0]} is shared with your team. Closing it closes it for everyone, and only you can reopen it, from this device.`;
	}
	closeRequestStore.set({
		open: true,
		request: {
			ids,
			title: single ? `Close ${shared[0]} for everyone?` : `Close ${ids.length} dashboards?`,
			description,
			actionLabel: single ? 'Close for everyone' : `Close ${ids.length} dashboards`,
		},
	});
}

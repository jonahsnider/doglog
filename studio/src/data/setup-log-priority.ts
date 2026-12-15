import type { RegisteredRouter } from '@tanstack/react-router';
import { currentDashboard } from '@/commands/dashboard-commands';
import { shownTuningDashboard } from '@/tuning/dashboard';
import { setVisibleBindings } from '@/data/log-priority';
import { subscribeDashboards } from '@/dashboards/dashboards';
import { alternateEntryName } from '@/data/samples';
import { dashboardEntryNames } from '@/data/live-priority';

export function setupLogPriority(router: RegisteredRouter): void {
	setVisibleBindings(
		() => {
			const dashboard = currentDashboard(router) ?? shownTuningDashboard(router);
			return dashboard ? dashboardEntryNames([dashboard]).flatMap((name) => [name, alternateEntryName(name)]) : [];
		},
		(refresh) => {
			const unsubscribe = subscribeDashboards(refresh);
			const unsubscribeRouter = router.subscribe('onResolved', refresh);
			return () => {
				unsubscribe();
				unsubscribeRouter();
			};
		},
	);
}

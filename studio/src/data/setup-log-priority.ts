import type { RegisteredRouter } from '@tanstack/react-router';
import { currentDashboard } from '@/commands/dashboard-commands';
import { setVisibleBindings } from '@/data/log-priority';
import { subscribeDashboards } from '@/dashboards/dashboards';
import { alternateEntryNames } from '@/data/samples';
import { dashboardEntryNames } from '@/data/live-priority';

export function setupLogPriority(router: RegisteredRouter): void {
	setVisibleBindings(
		() => {
			const dashboard = currentDashboard(router);
			return dashboard
				? dashboardEntryNames([dashboard]).flatMap((name) => [name].concat(alternateEntryNames(name)))
				: [];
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

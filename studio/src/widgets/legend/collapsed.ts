import { useSelector } from '@tanstack/react-store';
import { use, useEffect } from 'react';
import * as z from 'zod';
import { DashboardIdContext } from '@/dashboards/panes';
import { WidgetBindingsContext } from '@/entries/drag';
import { createPersistedAtom } from '@/lib/persisted-store';

const collapsedLegends = createPersistedAtom('collapsed-legends', z.array(z.string()), [], {
	nativeRenderer: true,
	saveInitial: false,
});

export function useLegendCollapsed(canCollapse: boolean) {
	const dashboardId = use(DashboardIdContext);
	const widget = use(WidgetBindingsContext);
	const key = JSON.stringify([dashboardId, widget?.paneId, widget?.widgetType]);
	const collapsed = useSelector(collapsedLegends, (keys) => keys.includes(key));
	useEffect(() => {
		if (collapsed && !canCollapse) {
			collapsedLegends.set((keys) => keys.filter((id) => id !== key));
		}
	}, [canCollapse, collapsed, key]);
	const setCollapsed = (next: boolean) => {
		if (canCollapse && next !== collapsed) {
			collapsedLegends.set((keys) => (next ? [...keys, key] : keys.filter((id) => id !== key)));
		}
	};
	return [canCollapse && collapsed, setCollapsed] as const;
}

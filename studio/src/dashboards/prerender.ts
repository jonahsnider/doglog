import { createAtom } from '@tanstack/store';
import type { PointerEvent } from 'react';

/**
 * The dashboard whose sidebar link is hovered or focused. The shown dashboard renders its panes hidden in the background,
 * so clicking the link only has to show them, see `PanesColumn`.
 */
export const prerenderedDashboard = createAtom<string | undefined>(undefined);

/** Handlers for a dashboard's link that render it in the background while it's hovered or focused */
export function prerenderProps(dashboardId: string, active: boolean) {
	const start = () => {
		if (!active) {
			prerenderedDashboard.set(dashboardId);
		}
	};
	// Unless another link took over since
	const stop = () => {
		if (prerenderedDashboard.get() === dashboardId) {
			prerenderedDashboard.set(undefined);
		}
	};
	return {
		// Taps open it right away, and touches that scroll the sidebar shouldn't render dashboards
		onPointerEnter: (event: PointerEvent) => {
			if (event.pointerType !== 'touch') {
				start();
			}
		},
		onPointerLeave: stop,
		onFocus: start,
		onBlur: stop,
	};
}

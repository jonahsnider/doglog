import { joinDashboardLayouts } from '@doglog/dashboards/panes/layout-snapshot';
import { isGuest } from '@/dashboards/scope';
import { canEditDashboards } from '@/embed/options';
import { createContext } from 'react';
import { toastManager } from '@/components/toast';
import { WidgetEntryLimitError } from '@doglog/dashboards/widgets/bindings';
import {
	createDashboard,
	type Dashboard,
	canDeleteDashboards,
	deleteDashboards,
	getDashboard,
	type SidebarTarget,
	updateDashboard,
} from '@/dashboards/dashboards';
import { DashboardLockedError, requireUnlocked } from '@doglog/dashboards/dashboards/lock';
import { showLockedToast } from '@/dashboards/lock-ui';
import { closeDashboards } from '@/dashboards/close-dashboards';
import { focusPane, zoomPane } from '@/dashboards/pane-state';
import { isCloudScope, requireCloud } from '@/cloud/session';
import { placeDashboard } from '@/dashboards/sharing';
import { isMobileLayout } from '@/lib/mobile-layout';
import {
	canJoinLayouts,
	canSplitPane,
	closePane,
	createPane,
	findPane,
	firstPane,
	paneIds,
	movePane,
	paneAfterClosing,
	type Pane,
	type PaneNode,
	type PaneSide,
	type SplitDirection,
	splitPane,
} from '@doglog/dashboards/panes/layout';

/** The layout of the dashboard showing a widget, so widgets can follow others, see `WidgetProps.layout` */
export const DashboardLayoutContext = createContext<PaneNode>({ kind: 'pane', id: '' });

/** The dashboard the entry browser or a widget is acting on */
export const DashboardIdContext = createContext('');

/**
 * Whether widgets draw their bodies yet. A dashboard that opens in view shows its panes first and fills in their widgets
 * after that frame, see `DashboardPanes`.
 */
export const WidgetBodiesShownContext = createContext(true);

/**
 * Change a dashboard's pane layout from the UI, showing feedback if the widget entry limit rejects the change.
 * @example updateLayout(dashboardId, (layout) => setPaneWidget(layout, paneId, widget))
 */
export function updateLayout(id: string, update: (layout: PaneNode) => PaneNode): void {
	updateDashboardEntries(id, (dashboard) => ({ ...dashboard, layout: update(dashboard.layout) }));
}

/** Show feedback for user actions the widget entry limit or a lock rejects, without committing them */
export function updateDashboardEntries(id: string, update: (dashboard: Dashboard) => Dashboard): void {
	try {
		updateDashboard(id, update);
	} catch (error) {
		if (error instanceof DashboardLockedError) {
			showLockedToast(id);
		} else if (error instanceof WidgetEntryLimitError) {
			toastManager.add({ type: 'warning', title: 'Couldn’t add to widget', description: error.message });
		} else {
			throw error;
		}
	}
}

/** The pane that keyboard shortcuts act on, the first pane if the focused pane is gone */
export function getFocusedPane(dashboard: Dashboard): Pane {
	const focused =
		dashboard.focusedPaneId === undefined ? undefined : findPane(dashboard.layout, dashboard.focusedPaneId);
	return focused ?? firstPane(dashboard.layout);
}

/** The pane filling the dashboard, `undefined` if it's gone or the only pane */
export function getZoomedPane(dashboard: Dashboard): Pane | undefined {
	const { layout, zoomedPaneId } = dashboard;
	return layout.kind === 'split' && zoomedPaneId !== undefined ? findPane(layout, zoomedPaneId) : undefined;
}

/** Zoom a pane to fill the dashboard and focus it, or restore the other panes if it's already zoomed */
export function toggleZoom(id: string, paneId: string): void {
	const dashboard = getDashboard(id);
	if (!dashboard || dashboard.layout.kind === 'pane') {
		return;
	}

	const zoomed = getZoomedPane(dashboard)?.id === paneId;
	zoomPane(id, zoomed ? undefined : paneId);
	focusPane(id, paneId);
}

export function allowedSplits(layout: PaneNode, paneId: string, locked: boolean | undefined) {
	const editable = locked !== true;
	return {
		splitRight: editable && canSplitPane(layout, paneId, 'row'),
		splitDown: editable && canSplitPane(layout, paneId, 'column'),
		splittable: editable,
	};
}

/** Split a pane and focus the new pane, if the layout has room for it. It goes after the pane, or before it with `before`. */
export function splitDashboardPane(id: string, paneId: string, direction: SplitDirection, before = false): void {
	updateDashboard(id, (dashboard) => {
		if (!canSplitPane(dashboard.layout, paneId, direction)) {
			return dashboard;
		}

		const newPane = createPane();
		return {
			...dashboard,
			layout: splitPane(dashboard.layout, paneId, direction, newPane, before),
			focusedPaneId: newPane.id,
		};
	});
}

/** Splits along the longer side of the pane's element, so adding several widgets tiles the dashboard instead of making slivers */
export function splitDirectionFor(paneId: string): SplitDirection {
	const rect = document.querySelector(`[data-pane-id="${CSS.escape(paneId)}"]`)?.getBoundingClientRect();
	return rect && rect.height > rect.width ? 'column' : 'row';
}

/** For a sidebar drop, focus the incoming pane even when its ID changed after reopening. */
export function combineDashboards(id: string, otherId: string, side: 'left' | 'right'): void {
	splitDashboards([id, otherId], side);
}

/** Join into the first dashboard only if every other dashboard can be closed. */
export function splitDashboards(ids: readonly string[], side?: 'left' | 'right'): boolean {
	const dashboards = ids.flatMap((id) => getDashboard(id) ?? []);
	const [first, ...others] = dashboards;
	const layouts = dashboards.map((d) => d.layout);
	if (
		!first ||
		others.length === 0 ||
		dashboards.length !== ids.length ||
		new Set(ids).size !== ids.length ||
		!canJoinLayouts(layouts)
	) {
		return false;
	}
	requireUnlocked(dashboards);
	const closing = others.map((other) => other.id);
	if (!canDeleteDashboards(closing)) {
		return false;
	}
	const layout = joinDashboardLayouts(layouts, side);
	let focusedPaneId = first.focusedPaneId;
	if (side) {
		const other = others[0]!;
		const index = paneIds(other.layout).indexOf(getFocusedPane(other).id);
		focusedPaneId = paneIds(layout)[index + (side === 'left' ? 0 : paneIds(first.layout).length)];
	}
	updateDashboard(first.id, (current) => ({ ...current, layout, focusedPaneId }));
	deleteDashboards(closing);
	return true;
}

/** Move a pane beside another pane and focus it, see `movePane()` */
export function moveDashboardPane(id: string, paneId: string, targetId: string, side: PaneSide): void {
	updateDashboard(id, (dashboard) => ({
		...dashboard,
		layout: movePane(dashboard.layout, paneId, targetId, side),
		focusedPaneId: paneId,
	}));
}

/**
 * Move a pane out of a dashboard into a new dashboard at `target` in the sidebar.
 * The only pane moves its whole dashboard there instead.
 */
export function movePaneToNewDashboard(id: string, paneId: string, target: SidebarTarget): void {
	const dashboard = getDashboard(id);
	const pane = dashboard && findPane(dashboard.layout, paneId);
	if (!dashboard || !pane) {
		return;
	}

	if (dashboard.layout.kind === 'pane') {
		placeDashboard(id, target);
		return;
	}

	if (
		isGuest(target.scope) ||
		!canEditDashboards() ||
		!requireCloud(isCloudScope(target.scope), 'share dashboards with your team')
	) {
		return;
	}
	// Checked before the new dashboard is made, so a locked dashboard's pane isn't copied
	requireUnlocked([dashboard]);
	const created = createDashboard();
	placeDashboard(created.id, target);
	updateDashboard(created.id, (other) => ({ ...other, layout: pane, focusedPaneId: pane.id }));
	closeDashboardPane(id, paneId);
}

/** Close a pane and focus the pane that takes its place, see `paneAfterClosing()` */
export function closeDashboardPane(id: string, paneId: string): void {
	updateDashboard(id, (dashboard) => {
		const focused = paneAfterClosing(dashboard.layout, paneId, isMobileLayout());
		return { ...dashboard, layout: closePane(dashboard.layout, paneId), focusedPaneId: focused?.id };
	});
}

/** Close the focused pane, or delete the dashboard if it's down to a single empty pane */
export function closeFocusedPane(id: string): void {
	const dashboard = getDashboard(id);
	if (!dashboard) {
		return;
	}

	if (dashboard.layout.kind === 'pane' && dashboard.layout.widget === undefined) {
		closeDashboards([id]);
	} else if (dashboard.locked === true) {
		showLockedToast(id);
	} else {
		closeDashboardPane(id, getFocusedPane(dashboard).id);
	}
}

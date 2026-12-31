// Kept apart from `@/dashboards/panes` since it needs the widget registry, which imports widgets that import that module
import { addEntries, widgetBindings } from '@doglog/dashboards/widgets/bindings';
import { type Dashboard, updateDashboard } from '@/dashboards/dashboards';
import { getFocusedPane, splitDirectionFor, updateDashboardEntries } from '@/dashboards/panes';
import {
	canSplitPane,
	createPane,
	type Pane,
	panes,
	setPaneWidget,
	type SplitDirection,
	splitPane,
	type Widget,
} from '@doglog/dashboards/panes/layout';
import { getWidgetType } from '@/widgets/registry';
import { optionValues, withInitialOptions } from '@doglog/dashboards/widgets/options';
import { bindsEntries } from '@doglog/dashboards/widgets/widget-definition';

/**
 * Add a widget's entries to a widget of the same type (preferring the focused pane), show the widget in the focused pane
 * if it's empty, or otherwise split the focused pane and show it in the new pane. The pane it ends up in is focused.
 * Returns the same dashboard if the focused pane can't be split in either direction.
 */
function withWidget(dashboard: Dashboard, widget: Widget): Dashboard {
	const focused = getFocusedPane(dashboard);
	const type = getWidgetType(widget.type);
	// Widgets without entries are only the same when their options are, ex. controllers on the same port
	const options = (other: Widget) => type && JSON.stringify(optionValues(type, other, []));
	const same = (pane: Pane) =>
		pane.widget?.type === widget.type &&
		(type === undefined || bindsEntries(type) || options(pane.widget) === options(widget));
	const matching = same(focused) ? focused : panes(dashboard.layout).find((pane) => same(pane));
	if (matching?.widget !== undefined) {
		const names = widgetBindings(widget).map((binding) => binding.name);
		return { ...dashboard, layout: addEntries(dashboard.layout, matching.id, names), focusedPaneId: matching.id };
	}

	const added = type ? withInitialOptions(type, widget, dashboard.layout) : widget;
	if (focused.widget === undefined) {
		return { ...dashboard, layout: setPaneWidget(dashboard.layout, focused.id, added), focusedPaneId: focused.id };
	}

	const preferred = splitDirectionFor(focused.id);
	const directions: SplitDirection[] = [preferred, preferred === 'row' ? 'column' : 'row'];
	const direction = directions.find((other) => canSplitPane(dashboard.layout, focused.id, other));
	// The focused pane's row and column are both full
	if (direction === undefined) {
		return dashboard;
	}

	const newPane = { ...createPane(), widget: added };
	const layout = splitPane(dashboard.layout, focused.id, direction, newPane);
	return { ...dashboard, layout, focusedPaneId: newPane.id };
}

/** Add a widget the user chose, see `withWidget()`. Shows a toast if the dashboard is locked. */
export function addDashboardWidget(id: string, widget: Widget): void {
	updateDashboardEntries(id, (dashboard) => withWidget(dashboard, widget));
}

/** Add a widget for an extension, see `withWidget()`. Throws an error if it can't be added. */
export function requireDashboardWidget(id: string, widget: Widget): void {
	updateDashboard(id, (dashboard) => {
		const updated = withWidget(dashboard, widget);
		if (updated === dashboard) {
			throw new Error('There’s no room for another pane. Close a pane, then try again.');
		}
		return updated;
	});
}

import { getFieldEntryParts } from '@/widgets/source-entries';
import { updateLayout } from '@/dashboards/panes';
import { getEntry, getVisibleEntry } from '@/data/data-store';
import { droppedEntryName, droppedGroupNames, type EntryDragData } from '@/entries/drag';
import { findPane, type PaneNode, setPaneWidget, type Widget } from '@doglog/dashboards/panes/layout';
import { addEntries, dropEntry, type EntryDrop, removeBinding } from '@doglog/dashboards/widgets/bindings';
import { setWidgetOption, withInitialOptions } from '@doglog/dashboards/widgets/options';
import { defaultWidget, getWidgetType } from '@/widgets/registry';
import { acceptsDrop } from '@doglog/dashboards/widgets/widget-definition';

/**
 * The widget an empty pane shows when `dragged` is dropped on it: the entry's default widget, the same one
 * double-clicking it adds. A group uses the default widget of most of its entries, the first one's on ties.
 */
export function droppedWidget({ name, field, group }: EntryDragData): Widget | undefined {
	const widgets = (group ?? [{ name, field }]).flatMap((item) => {
		// Like double-clicking, rows showing a struct's only field add the field
		const entry = getEntry(item.field ?? item.name);
		const widget = entry && defaultWidget(entry);
		return widget ? [widget] : [];
	});
	const counts = new Map<string, number>();
	for (const widget of widgets) {
		counts.set(widget.type, (counts.get(widget.type) ?? 0) + 1);
	}
	const most = Math.max(...counts.values());
	return widgets.find((widget) => counts.get(widget.type) === most);
}

/** Show the widget for entries dropped on an empty pane, see `droppedWidget()` */
function dropOnEmptyPane(layout: PaneNode, dragged: EntryDragData, paneId: string): PaneNode {
	const widget = droppedWidget(dragged);
	const type = widget && getWidgetType(widget.type);
	if (!type) {
		return layout;
	}
	const shown = setPaneWidget(layout, paneId, withInitialOptions(type, widget, layout));
	if (dragged.group) {
		return addEntries(shown, paneId, droppedGroupNames(type, dragged.group));
	}
	// Like dropping it on another widget, an entry dragged out of a widget moves out of it
	const { paneId: fromPaneId, bindingId } = dragged;
	return fromPaneId !== undefined && bindingId !== undefined ? removeBinding(shown, fromPaneId, bindingId) : shown;
}

/**
 * Bind the entries dropped on a pane's widget, or pick its option when a single entry is dropped (see `optionFromEntry`).
 * Entries dropped on an empty pane show their default widget there.
 */
export function dropDashboardEntry(id: string, dragged: EntryDragData, to: EntryDrop): void {
	updateLayout(id, (layout) => {
		const widget = findPane(layout, to.paneId)?.widget;
		if (widget === undefined) {
			return dropOnEmptyPane(layout, dragged, to.paneId);
		}
		const type = getWidgetType(widget.type);
		if (!type) {
			return layout;
		}
		const parts = getFieldEntryParts(type, widget);
		if (dragged.group) {
			return addEntries(layout, to.paneId, droppedGroupNames(type, dragged.group, parts));
		}
		const name = droppedEntryName(type, dragged, parts);
		if (!acceptsDrop(type, name, getVisibleEntry(name), parts)) {
			return layout;
		}
		const { paneId, bindingId } = dragged;
		const from = paneId !== undefined && bindingId !== undefined ? { paneId, bindingId } : undefined;
		const option = type.optionFromEntry?.(name);
		return option ? setWidgetOption(layout, to.paneId, option.id, option.value) : dropEntry(layout, { name, from }, to);
	});
}

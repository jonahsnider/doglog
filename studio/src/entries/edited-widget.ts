import { useEffect, useMemo } from 'react';
import type { Dashboard } from '@/dashboards/dashboards';
import { updateLayout } from '@/dashboards/panes';
import type { PartEntry } from '@doglog/dashboards/three/robot-parts';
import { useRobotParts } from '@/three/robot-parts-store';
import { useBindingSources } from '@/widgets/source-entries';
import type { Entry } from '@/data/data-store';
import type { EntryDragItem } from '@/entries/drag';
import { stopEditing, useEditing } from '@/entries/editing';
import type { EntryTreeNode } from '@/entries/tree';
import { findPane } from '@doglog/dashboards/panes/layout';
import { fieldEntryParts, addEntries, setBoundEntries, widgetBindings } from '@doglog/dashboards/widgets/bindings';
import { findWidgetType, useWidgetTypes } from '@/widgets/registry';
import type { WidgetType } from '@/widgets/widget-type';
import { bindsEntries } from '@doglog/dashboards/widgets/widget-definition';

/** The widget whose entries the entry browser is editing, see `startEditing()` */
export type EditedWidget = {
	paneId: string;
	type: WidgetType;
	parts: readonly PartEntry[] | undefined;
	/** Names of the entries the widget shows */
	bound: readonly string[];
	/** Bind or unbind every binding of entries, as one change */
	setBound: (names: readonly string[], bound: boolean) => void;
};

/** The widget being edited in this dashboard, `undefined` when its pane was closed or its widget doesn't take entries anymore */
export function useEditedWidget(dashboard: Dashboard): EditedWidget | undefined {
	const widgetTypes = useWidgetTypes();
	const editing = useEditing();
	const pane = editing?.dashboardId === dashboard.id ? findPane(dashboard.layout, editing.paneId) : undefined;
	const type = pane?.widget && findWidgetType(widgetTypes, pane.widget.type);
	const edited = type && bindsEntries(type) ? type : undefined;
	const stale = editing !== undefined && edited === undefined;
	// Opening another dashboard, closing the pane, or changing its widget stops editing
	useEffect(() => {
		if (stale) {
			stopEditing();
		}
	}, [stale]);

	const widget = pane?.widget;
	const robotParts = useRobotParts();
	const saved = widgetBindings(widget, robotParts);
	const sources = useBindingSources(saved);
	// oxlint-disable-next-line studio/no-manual-memo -- React Compiler doesn't memoize this on its own
	return useMemo(() => {
		if (edited === undefined || editing === undefined) {
			return undefined;
		}
		const { dashboardId, paneId } = editing;
		const bound = [...new Set(saved.map((binding) => binding.name))];
		return {
			paneId,
			type: edited,
			parts: fieldEntryParts(edited, widget, () => undefined, robotParts, sources),
			bound,
			setBound: (names, on) => {
				const changed = new Set(names);
				updateLayout(dashboardId, (layout) =>
					on
						? addEntries(layout, paneId, names)
						: setBoundEntries(
								layout,
								paneId,
								bound.filter((other) => !changed.has(other)),
							),
				);
			},
		};
	}, [edited, editing, widget, robotParts, sources, saved]);
}

export function hiddenEntriesNote(all: readonly Entry[], shown: readonly Entry[], type: WidgetType): string {
	const count = all.length - shown.length;
	return `Hiding ${count} ${count === 1 ? 'entry' : 'entries'} the ${type.name.toLowerCase()} can't show`;
}

/**
 * The checkbox that changed and whether it's checked now, one changes at a time. Only entries in `toggleable` count,
 * since groups without an entry have no checkbox.
 */
export function changedCheckbox(
	bound: readonly string[],
	checked: readonly string[],
	toggleable: ReadonlySet<string>,
): { name: string; checked: boolean } | undefined {
	const was = new Set(bound);
	const now = new Set(checked);
	const added = checked.find((name) => !was.has(name) && toggleable.has(name));
	if (added !== undefined) {
		return { name: added, checked: true };
	}
	const removed = bound.find((name) => !now.has(name) && toggleable.has(name));
	return removed === undefined ? undefined : { name: removed, checked: false };
}

/** The descendants bound together by dragging or checking a group that isn't an entry itself */
export function groupEntries(nodes: readonly EntryTreeNode[]): Map<string, EntryDragItem[]> {
	const groups = new Map<string, EntryDragItem[]>();
	const collect = (node: EntryTreeNode): EntryDragItem[] => {
		const entries = (node.children ?? []).flatMap((child) => collect(child));
		if (node.children && !node.entry && node.section === undefined) {
			groups.set(node.value, entries);
		}
		return node.entry ? [{ name: node.value, field: node.field?.name }, ...entries] : entries;
	};
	for (const node of nodes) {
		collect(node);
	}
	return groups;
}

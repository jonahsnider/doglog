import { useDragDropMonitor } from '@dnd-kit/react';
import { useSortable } from '@dnd-kit/react/sortable';
import { useState } from 'react';
import { type DashboardDragData, dashboardDragType, dashboardSensors } from '@/dashboards/drag';
import type { Dashboard } from '@/dashboards/dashboards';

function pixels(value: string): number {
	return Number(value.slice(0, -'px'.length));
}

/** Lets a dashboard be dragged by its link to reorder it, or to the other section to share or unshare it */
export function useDashboardSortable(dashboard: Dashboard, sectionIndex: number, renaming: boolean, present: boolean) {
	const [item, setItem] = useState<HTMLElement | null>(null);
	const { handleRef, isDragSource } = useSortable({
		// Left out while renaming, since dnd-kit would make the item its drag handle in place of the unmounted link,
		// and never remove the tab stop and ARIA attributes it adds
		element: renaming ? null : item,
		// Sharing a dashboard keeps its ID, so the one that shows up in the shared section would take over the drop otherwise
		id: `${dashboard.shared ? 'shared' : 'local'}-${dashboard.id}`,
		index: sectionIndex,
		group: dashboard.shared ? 'shared' : 'local',
		type: dashboardDragType,
		// Dropping a dashboard in the other section shares or unshares it, see `useNewDashboardDrop()`
		accept: (source) => source.type === dashboardDragType && source.data['shared'] === dashboard.shared,
		data: { dashboardId: dashboard.id, shared: dashboard.shared } satisfies DashboardDragData,
		sensors: dashboardSensors,
		disabled: renaming || !present,
	});
	// Starts closing its spot while dragged out of its section, see `sidebar-ui.css`. dnd-kit puts it back in its spot when
	// it's dropped, from where it keeps closing, ex. part of the way there after a quick drop in the other section.
	const [leavingMargin, setLeavingMargin] = useState<string>();
	useDragDropMonitor({
		onDragEnd: ({ operation, canceled }) => {
			const { source, target } = operation;
			const leaving =
				target !== null && !(target.type === dashboardDragType && target.data['shared'] === dashboard.shared);
			const placeholder = item?.parentElement?.querySelector(':scope > [data-dnd-placeholder]');
			if (source?.element === item && !canceled && leaving && placeholder) {
				// In rem like the margin it closes to, motion can't animate between units
				const rem = pixels(getComputedStyle(document.documentElement).fontSize);
				setLeavingMargin(`${pixels(getComputedStyle(placeholder).marginBottom) / rem}rem`);
			}
		},
	});
	return { setItem, handleRef, isDragSource, leavingMargin };
}

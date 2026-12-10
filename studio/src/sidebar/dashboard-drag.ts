import { Feedback } from '@dnd-kit/dom';
import { useDraggable } from '@dnd-kit/react';
import { useState } from 'react';
import type { Dashboard, SidebarRow } from '@/dashboards/dashboards';
import { type DashboardDragData, dashboardDragType, dashboardSensors } from '@/dashboards/drag';

/**
 * Lets a dashboard be dragged by its link to move it in the sidebar, to the other section to share or unshare it, or
 * onto the open dashboard's split zones. A selected dashboard brings the rest of the selection.
 */
export function useDashboardDrag(
	dashboard: Dashboard,
	row: SidebarRow,
	ids: readonly string[],
	renaming: boolean,
	present: boolean,
) {
	const [item, setItem] = useState<HTMLElement | null>(null);
	const { handleRef, isDragSource } = useDraggable<DashboardDragData>({
		// Left out while renaming, since dnd-kit would make the item its drag handle in place of the unmounted link,
		// and never remove the tab stop and ARIA attributes it adds
		element: renaming ? undefined : (item ?? undefined),
		// Sharing a dashboard keeps its ID, so the one that shows up in the shared section would take over the drag otherwise
		id: `${dashboard.shared ? 'shared' : 'local'}-${dashboard.id}`,
		type: dashboardDragType,
		data: { dashboardId: dashboard.id, ids, shared: dashboard.shared, scope: row.scope, depth: row.depth },
		sensors: dashboardSensors,
		// Leaves its spot while dragged, so only the drop placeholder shows where it goes
		plugins: [Feedback.configure({ feedback: 'move' })],
		disabled: renaming || !present,
	});
	return { setItem, handleRef, isDragSource };
}

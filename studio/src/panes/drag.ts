import { type Draggable, PointerActivationConstraints } from '@dnd-kit/dom';
import { KeyboardSensor, PointerSensor, useDraggable, useDroppable } from '@dnd-kit/react';
import { useVideoExport } from '@/desktop/video-export';
import type { SidebarTarget } from '@/dashboards/dashboards';
import type { Pane, PaneSide } from '@doglog/dashboards/panes/layout';

/** Drag type of panes, dragged by their header */
export const paneDragType = 'pane';

export type PaneDragData = { dashboardId: string; paneId: string; widgetType: string | undefined };

/** Data of a pane that other panes can be dropped beside */
export type PaneDropData = { kind: 'pane'; paneId: string };

/**
 * Data of the sidebar's shared dashboards or the others. Dropping a pane there moves it to a new dashboard at `target`,
 * dropping a dashboard or folder moves it there, sharing or unsharing it to get there. `target` is unset where what's
 * dragged can't go.
 */
export type NewDashboardDropData = { kind: 'new-dashboard'; shared: boolean; target: SidebarTarget | undefined };

export function isPaneDrag(source: Draggable | null | undefined): source is Draggable<PaneDragData> {
	return source?.type === paneDragType;
}

export function isNewDashboardDrop(data: Record<string, unknown> | undefined): data is NewDashboardDropData {
	return data?.['kind'] === 'new-dashboard';
}

export function isPaneDrop(data: Record<string, unknown> | undefined): data is PaneDropData {
	return data?.['kind'] === 'pane';
}

const sensors = [
	// Only start once the pointer moves, so the header's buttons still get clicks
	PointerSensor.configure({ activationConstraints: [new PointerActivationConstraints.Distance({ value: 5 })] }),
	// The header becomes a button, so it can be picked up from the keyboard too
	KeyboardSensor,
];

/**
 * Lets a pane be dragged by its title to move it beside another pane or into a new dashboard.
 * The only pane can still be dropped on the sidebar to move its dashboard. Panes that aren't `movable` can't be dragged.
 * Attach `dragRef` to the title and `dropRef` to the pane.
 */
export function usePaneDrag(dashboardId: string, pane: Pane, movable: boolean) {
	const exporting = useVideoExport() !== undefined;
	const { ref: dragRef, isDragging } = useDraggable<PaneDragData>({
		id: `pane-${pane.id}`,
		type: paneDragType,
		sensors,
		data: { dashboardId, paneId: pane.id, widgetType: pane.widget?.type },
		// Video export mode keeps the layout it previews
		disabled: exporting || !movable,
	});
	const { ref: dropRef, isDropTarget } = useDroppable<PaneDropData>({
		id: `pane-drop-${pane.id}`,
		accept: (source) => source.type === paneDragType && source.data['paneId'] !== pane.id,
		data: { kind: 'pane', paneId: pane.id },
	});
	return { dragRef, isDragging, dropRef, isDropTarget };
}

/** The side of `rect` nearest to `point`, where a pane dropped there goes */
export function nearestSide(rect: DOMRect, point: { x: number; y: number }): PaneSide {
	const x = (point.x - rect.left) / rect.width;
	const y = (point.y - rect.top) / rect.height;
	const distances: [PaneSide, number][] = [
		['left', x],
		['right', 1 - x],
		['top', y],
		['bottom', 1 - y],
	];
	return distances.reduce((nearest, other) => (other[1] < nearest[1] ? other : nearest))[0];
}

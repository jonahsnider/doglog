import { type Draggable, PointerActivationConstraints } from '@dnd-kit/dom';
import { KeyboardSensor, PointerSensor } from '@dnd-kit/react';

/** Drag type of dashboards in the sidebar */
export const dashboardDragType = 'dashboard';

/** Drag type of folders in the sidebar */
export const folderDragType = 'folder';

/**
 * A dashboard dragged in the sidebar, with the rest of the selection when it's selected. `scope` is its folder tree's,
 * `depth` how deep it is in it.
 */
export type DashboardDragData = {
	dashboardId: string;
	ids: readonly string[];
	shared: boolean;
	scope: string | undefined;
	depth: number;
};

export type FolderDragData = { folderId: string; shared: boolean; scope: string | undefined; depth: number };

/** Data of a split zone, dropping a dashboard on it adds its panes to the open dashboard on that side */
export type SplitZoneData = { kind: 'split-zone'; dashboardId: string; side: 'left' | 'right' };

export function isDashboardDrag(source: Draggable | null | undefined): source is Draggable<DashboardDragData> {
	return source?.type === dashboardDragType;
}

export function isFolderDrag(source: Draggable | null | undefined): source is Draggable<FolderDragData> {
	return source?.type === folderDragType;
}

export function isSplitZone(data: Record<string, unknown> | undefined): data is SplitZoneData {
	return data?.['kind'] === 'split-zone';
}

export const dashboardSensors = [
	// Only start dragging once the pointer moves, so clicking a dashboard still opens it
	PointerSensor.configure({ activationConstraints: [new PointerActivationConstraints.Distance({ value: 5 })] }),
	// Enter opens the focused dashboard, so only Space picks it up
	KeyboardSensor.configure({ keyboardCodes: { ...KeyboardSensor.defaults.keyboardCodes, start: ['Space'] } }),
];

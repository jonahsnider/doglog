import { useDragDropMonitor, useDragOperation, useDroppable } from '@dnd-kit/react';
import { type RefObject, useState } from 'react';
import { dashboardDragType } from '@/dashboards/drag';
import { type NewDashboardDropData, paneDragType } from '@/panes/drag';

export type DraggedKind = 'pane' | 'dashboard';

let landing: { dashboardId: string; offset: string } | undefined;

/**
 * Remembers where a dashboard dropped in the other section was, relative to the drop placeholder in `section` it shows up
 * in place of, so it moves the rest of the way in instead of jumping there, see `dropLanding()`
 */
export function recordDropLanding(
	dashboardId: string,
	dragged: Element | undefined,
	section: Element | undefined,
): void {
	const from = dragged?.getBoundingClientRect();
	const to = section?.querySelector('[data-sidebar="drop-placeholder"]')?.getBoundingClientRect();
	landing = from && to ? { dashboardId, offset: `${((from.top - to.top) / to.height) * 100}%` } : undefined;
}

/** Where a dashboard dropped in the other section starts moving in from, as a vertical offset from its spot */
export function dropLanding(dashboardId: string): string | undefined {
	return landing?.dashboardId === dashboardId ? landing.offset : undefined;
}

/** Whether anything is being dragged, so the sidebar's dashboards don't show tooltips and previews while they're passed over */
export function useDragging(): boolean {
	const [dragging, setDragging] = useState(false);
	useDragDropMonitor({
		onDragStart: () => setDragging(true),
		onDragEnd: () => setDragging(false),
	});
	return dragging;
}

/** Panes can be dropped on either section, dashboards only on the other one, they're reordered within theirs by sorting */
function accepts(source: { type?: unknown; data: Record<string, unknown> }, shared: boolean): boolean {
	return source.type === paneDragType || (source.type === dashboardDragType && source.data['shared'] !== shared);
}

/** What's being dragged, if it could be dropped on the shared dashboards (`shared`) or the others, until it's in its spot */
export function useDragged(shared: boolean): DraggedKind | undefined {
	const { source } = useDragOperation();
	if (!source || !accepts(source, shared)) {
		return undefined;
	}
	return source.type === paneDragType ? 'pane' : 'dashboard';
}

/**
 * Whether a dashboard from the shared dashboards (`shared`) or the others is dragged anywhere but among them, so its spot
 * closes
 */
export function useMovingOut(shared: boolean): boolean {
	const dragging = useDragging();
	const { source, target } = useDragOperation();
	const inSection = target?.type === dashboardDragType && target.data['shared'] === shared;
	// Stays closed once it's dropped somewhere that takes it out of its section, until its row finishes closing it, instead
	// of opening for a frame before dnd-kit puts the row back in it. Opens as soon as it's dropped anywhere else, so it's in
	// place by the time the dashboard lands back in it.
	const [droppedOut, setDroppedOut] = useState(false);
	useDragDropMonitor({
		onDragStart: () => setDroppedOut(false),
		onDragEnd: ({ operation, canceled }) => setDroppedOut(!canceled && operation.target !== null),
	});
	return (
		(dragging || droppedOut) && source?.type === dashboardDragType && source.data['shared'] === shared && !inSection
	);
}

/**
 * Lets panes be dropped on the sidebar's shared dashboards or the others to move them to a new dashboard, and dashboards
 * from the other section to move them over, added where the pointer is. Attach `ref` to the drop area, and render a
 * placeholder at `dropIndex` (`undefined` when nothing is over it) in `list`, whose dashboards are marked with
 * `data-dashboard-index`. `dragged` is what's being dragged, if it could be dropped here. `dropped` is on while what was
 * dropped here shows up in the placeholder's spot.
 */
export function useNewDashboardDrop(
	list: RefObject<HTMLElement | null>,
	placeholder: RefObject<HTMLElement | null>,
	shared: boolean,
) {
	const [index, setIndex] = useState(0);
	const newDashboardId = shared ? 'new-shared-dashboard' : 'new-dashboard';
	const dragged = useDragged(shared);
	const { ref, isDropTarget } = useDroppable<NewDashboardDropData>({
		id: newDashboardId,
		accept: (source) => accepts(source, shared),
		data: { kind: 'new-dashboard', shared, index },
	});
	// Set along with the drop moving its dashboard here, while it stays the drop target until dnd-kit finishes the drop
	const [dropped, setDropped] = useState(false);
	if (dropped && !isDropTarget) {
		setDropped(false);
	}
	useDragDropMonitor({
		onDragEnd: ({ operation, canceled }) => {
			if (!canceled && operation.target?.id === newDashboardId) {
				setDropped(true);
			}
		},
		onDragMove: ({ operation }) => {
			if (operation.target?.id !== newDashboardId || !list.current) {
				return;
			}

			// Dashboards after the placeholder are pushed down by it, so they're measured as if it wasn't there
			const next = placeholder.current?.nextElementSibling;
			const shift =
				placeholder.current && next
					? next.getBoundingClientRect().top - placeholder.current.getBoundingClientRect().top
					: 0;
			const { y } = operation.position.current;
			const above = [...list.current.querySelectorAll<HTMLElement>('[data-dashboard-index]')].filter((item) => {
				const rect = item.getBoundingClientRect();
				const top = Number(item.dataset['dashboardIndex']) >= index ? rect.top - shift : rect.top;
				return y > top + rect.height / 2;
			});
			if (above.length !== index) {
				setIndex(above.length);
			}
		},
	});
	return { ref, dropIndex: isDropTarget && !dropped ? index : undefined, dragged, dropped };
}

import { isGuest } from '@/dashboards/scope';
import type { Draggable } from '@dnd-kit/dom';
import { useDragDropMonitor, useDragOperation, useDroppable } from '@dnd-kit/react';
import { type RefObject, useEffect, useState } from 'react';
import { type SidebarRow, type SidebarTarget, topPlacement } from '@/dashboards/dashboards';
import { dashboardDragType, folderDragType, isDashboardDrag, isFolderDrag } from '@/dashboards/drag';
import { dropPlacement, setFolderCollapsed, visibleRows } from '@/dashboards/folders';
import { canMoveBetween, defaultSharedScope } from '@/dashboards/sharing';
import { type NewDashboardDropData, paneDragType } from '@/panes/drag';

export type DraggedKind = 'pane' | 'dashboard' | 'folder';

/** What's dragged over the sidebar. Panes have no `scope`, they can go anywhere. */
type DraggedItem = {
	kind: DraggedKind;
	ids: readonly string[];
	shared: boolean;
	scope: string | undefined;
	depth: number;
};

/** Each level of folders is indented this far, matching `--spacing-3` */
const indent = 12;
/** Holding a drag over a collapsed folder this long expands it */
const expandDelay = 600;

function draggedItem(source: Draggable | null | undefined): DraggedItem | undefined {
	if (source?.type === paneDragType) {
		return { kind: 'pane', ids: [], shared: false, scope: undefined, depth: Number.NEGATIVE_INFINITY };
	}
	if (isDashboardDrag(source)) {
		const { ids, shared, scope, depth } = source.data;
		return { kind: 'dashboard', ids, shared, scope, depth };
	}
	if (isFolderDrag(source)) {
		const { folderId, shared, scope, depth } = source.data;
		return { kind: 'folder', ids: [folderId], shared, scope, depth };
	}
	return undefined;
}

let landing: { dashboardId: string; offset: string } | undefined;

/**
 * Remembers where a dropped dashboard was, relative to the drop placeholder in `section` it shows up in place of, so it
 * moves the rest of the way in instead of jumping there, see `dropLanding()`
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

/** Where a dropped dashboard starts moving in from, as a vertical offset from its spot */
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

/** What's being dragged, if it could be dropped in the sidebar */
export function useDraggedKind(): DraggedKind | undefined {
	const { source } = useDragOperation();
	return draggedItem(source)?.kind;
}

type DropPosition = { index: number; depth: number; into: string | undefined };

/**
 * Lets dashboards, folders, and panes be dropped on one of the sidebar's sections, moving them where the pointer is:
 * between `rows`, indented by how far it moved sideways, or into the folder whose row it's over. Panes move to a new
 * dashboard. Attach `ref` to the drop area, mark the rows rendered in `list` with `data-row-index` from `dropRows`, and
 * render a placeholder before `dropRows[drop.index]`. `dragged` is what's being dragged, if it could be dropped here.
 * `dropped` is on while what was dropped here shows up in the placeholder's spot. `hidden` is a dragged folder, whose
 * contents aren't shown.
 */
export function useSectionDrop(
	list: RefObject<HTMLElement | null>,
	placeholder: RefObject<HTMLElement | null>,
	shared: boolean,
	rows: readonly SidebarRow[],
	collapsed: ReadonlySet<string>,
) {
	const [position, setPosition] = useState<DropPosition>({ index: 0, depth: 0, into: undefined });
	const dropId = shared ? 'new-shared-dashboard' : 'new-dashboard';
	const { source } = useDragOperation();
	const item = draggedItem(source);
	const hidden = item?.kind === 'folder' ? item.ids[0] : undefined;
	const draggedIds = new Set(item?.ids);
	const dropRows = visibleRows(rows, collapsed, hidden).filter((row) => !draggedIds.has(row.id));
	const target = item && targetAt(dropRows, collapsed, position, item, shared);
	const { ref, isDropTarget } = useDroppable<NewDashboardDropData>({
		id: dropId,
		accept: [paneDragType, dashboardDragType, folderDragType],
		data: { kind: 'new-dashboard', shared, target },
	});
	// Set along with the drop moving its dashboard here, while it stays the drop target until dnd-kit finishes the drop
	const [dropped, setDropped] = useState(false);
	if (dropped && !isDropTarget) {
		setDropped(false);
	}

	const active = isDropTarget && !dropped && target !== undefined;
	useExpandWhileOver(active ? position.into : undefined, collapsed);

	useDragDropMonitor({
		onDragEnd: ({ operation, canceled }) => {
			if (!canceled && operation.target?.id === dropId) {
				setDropped(true);
			}
		},
		onDragMove: ({ operation }) => {
			const dragged = draggedItem(operation.source);
			if (operation.target?.id !== dropId || !list.current || !dragged) {
				return;
			}

			const { x, y } = operation.position.current;
			const next = pointerPosition(list.current, placeholder.current, position.index, y);
			const depth = dragged.depth + (x - operation.position.initial.x) / indent;
			if (
				next.index !== position.index ||
				next.into !== position.into ||
				Math.round(depth) !== Math.round(position.depth)
			) {
				setPosition({ ...next, depth });
			}
		},
	});

	const kind = source && target ? item?.kind : undefined;
	return {
		ref,
		drop: active ? { ...position, depth: target.depth } : undefined,
		dropRows,
		dragged: kind,
		/** Whether what's dragged comes from the other section, so dropping it shares it or stops sharing it */
		crossing: kind !== undefined && kind !== 'pane' && item?.shared !== shared,
		hidden,
		dropped,
	};
}

/** Expands `folderId` if it's collapsed and a drag is held over it */
function useExpandWhileOver(folderId: string | undefined, collapsed: ReadonlySet<string>) {
	const expand = folderId !== undefined && collapsed.has(folderId) ? folderId : undefined;
	useEffect(() => {
		if (expand === undefined) {
			return undefined;
		}
		const timer = setTimeout(() => setFolderCollapsed(expand, false), expandDelay);
		return () => clearTimeout(timer);
	}, [expand]);
}

/**
 * Which row in `list` the pointer at `y` is before, and the folder it's over. `placeholderIndex` is where the
 * placeholder is rendered now.
 */
function pointerPosition(
	list: HTMLElement,
	placeholder: HTMLElement | null,
	placeholderIndex: number,
	y: number,
): Omit<DropPosition, 'depth'> {
	const items = [...list.querySelectorAll<HTMLElement>('[data-row-index]')];
	// Dropping on the middle of a folder's row moves into it
	const folder = items.find((element) => {
		const rect = element.getBoundingClientRect();
		return (
			element.dataset['folderId'] !== undefined && y > rect.top + rect.height / 4 && y < rect.bottom - rect.height / 4
		);
	});
	// Rows after the placeholder are pushed down by it, so they're measured as if it wasn't there
	const next = placeholder?.nextElementSibling;
	const shift = placeholder && next ? next.getBoundingClientRect().top - placeholder.getBoundingClientRect().top : 0;
	const index = items.filter((element) => {
		const rect = element.getBoundingClientRect();
		const top = Number(element.dataset['rowIndex']) >= placeholderIndex ? rect.top - shift : rect.top;
		return y > top + rect.height / 2;
	}).length;
	return { index, into: folder?.dataset['folderId'] };
}

/** Where `item` goes when dropped at `position`, or nothing if it can't go there */
function targetAt(
	rows: readonly SidebarRow[],
	collapsed: ReadonlySet<string>,
	position: DropPosition,
	item: DraggedItem,
	shared: boolean,
): (SidebarTarget & { depth: number }) | undefined {
	const intoRow = position.into === undefined ? undefined : rows.find((row) => row.id === position.into);
	let target: SidebarTarget & { depth: number };
	if (intoRow) {
		target = {
			scope: intoRow.scope,
			placement: { parentId: intoRow.id, afterId: undefined },
			depth: intoRow.depth + 1,
		};
	} else {
		const { depth, ...placement } = dropPlacement(rows, collapsed, position.index, position.depth);
		const anchor = rows.find((row) => row.id === (placement.afterId ?? placement.parentId));
		const scope = shared ? ((anchor ?? rows[0])?.scope ?? defaultSharedScope()) : undefined;
		target = { scope, placement, depth };
	}
	if (shared && !intoRow && isGuest(target.scope) && (item.kind === 'pane' || item.scope === undefined)) {
		const scope = defaultSharedScope();
		if (scope === undefined) {
			return undefined;
		}
		return { scope, placement: topPlacement, depth: 0 };
	}
	if (item.kind === 'pane' ? !isGuest(target.scope) : canMoveBetween(item.scope, target.scope)) {
		return target;
	}
	// Robot-only dashboards that can't move to Cloud go to the top of the others, below the last Cloud dashboard
	const below = rows[position.index];
	if (!intoRow && below !== undefined && below.scope === item.scope && below.depth === 0) {
		return { scope: item.scope, placement: topPlacement, depth: 0 };
	}
	return undefined;
}

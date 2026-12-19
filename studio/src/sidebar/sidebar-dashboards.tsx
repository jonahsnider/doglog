import { isGuest } from '@/dashboards/scope';
import { isCloudScope } from '@/cloud/session';
// oxlint-disable max-lines -- Both sections share their rows, drops, and menus
import { useEditableDashboards } from '@/embed/options';
import { colorVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useLocation, useParams, useRouter } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import PlusIcon from 'lucide-react/icons/plus';
import { AnimatePresence, domAnimation, LazyMotion, m } from 'motion/react';
import {
	type MouseEvent,
	type PointerEvent,
	type ReactNode,
	type SyntheticEvent,
	useLayoutEffect,
	useRef,
	useState,
} from 'react';
import { useResizeObserver } from 'usehooks-ts';
import { AppContextMenu, type MenuEntry } from '@/components/app-context-menu';
import { TooltipLabel } from '@/components/tooltip-label';
import { DropPlaceholder } from '@/sidebar/drop-placeholder';
import { SectionLabel } from '@/sidebar/section-label';
import { newDashboard, reopenDashboard, shortcuts } from '@/commands/commands';
import {
	closedStore,
	closeItems,
	type Dashboard,
	type SidebarRow,
	useDashboards,
	useSidebarRows,
	useVisibleDashboards,
} from '@/dashboards/dashboards';
import { collapsedFoldersStore, folderPath, visibleRows } from '@/dashboards/folders';
import { duration, easing, useMotionTransition } from '@/lib/motion';
import { DashboardItem } from '@/sidebar/dashboard-item';
import { DashboardsDivider } from '@/sidebar/dashboards-divider';
import { type DraggedKind, useDraggedKind, useDragging, useSectionDrop } from '@/sidebar/drag';
import { descendants, moveToMenu, newSectionFolder } from '@/sidebar/folder-actions';
import { FolderItem } from '@/sidebar/folder-item';
import { type DashboardSelection, useDashboardSelection } from '@/sidebar/selection';
import { SharingStatus } from '@/sidebar/sharing-status';
import {
	type BoxPart,
	type RowBox,
	SidebarGroup,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
} from '@/sidebar/sidebar-ui';

const styles = stylex.create({
	// Fills the rest of the sidebar, so right-clicking anywhere under the dashboards opens their menu
	sections: {
		display: 'flex',
		flex: 1,
		flexDirection: 'column',
	},
	shared: {
		paddingBottom: 0,
	},
	// The bottom section fills the blank space so it's still a drop target there
	local: {
		flex: 1,
		paddingTop: 0,
	},
	dragging: {
		pointerEvents: 'none',
	},
	// Clips the heading while its height opens, so the dashboards below slide down with it
	headingClip: {
		overflow: 'hidden',
	},
	newDashboard: {
		color: colorVars['--color-text-secondary'],
	},
});

function isEmptySpace(target: EventTarget): boolean {
	return target instanceof Element && !target.closest('[data-sidebar="menu-item"]');
}

function stopPropagation(event: SyntheticEvent): void {
	event.stopPropagation();
}

function preserveRowMenu(event: SyntheticEvent<HTMLElement>): void {
	// Rows normally handle their own menu. When renaming, also keep the section trigger from replacing the browser's menu.
	if (
		!(event.target instanceof Element) ||
		!event.currentTarget.contains(event.target) ||
		!isEmptySpace(event.target)
	) {
		event.stopPropagation();
	}
}

export function SidebarDashboards() {
	const router = useRouter();
	const dashboards = useDashboards();
	const visible = useVisibleDashboards();
	const rows = useSidebarRows();
	const collapsed = new Set(useSelector(collapsedFoldersStore));
	const selection = useDashboardSelection(visible, (ids) => moveToMenu({ router, rows, ids, kind: 'dashboards' }));
	const canReopen = useSelector(closedStore, (groups) => groups.length > 0);
	// Blank space in the Shared section makes shared folders
	const menuItems = (shared: boolean): MenuEntry[] => [
		{ label: 'New dashboard', shortcut: shortcuts.newDashboard, onSelect: () => newDashboard(router) },
		...(STUDIO_SYSTEMCORE
			? [{ label: 'New personal dashboard', onSelect: () => newDashboard(router, undefined, false) }]
			: []),
		{ label: 'New folder', onSelect: () => newSectionFolder(shared) },
		{
			label: 'Reopen closed dashboard',
			shortcut: shortcuts.reopenDashboard,
			disabled: !canReopen,
			onSelect: () => reopenDashboard(router),
		},
	];
	// Like a browser's pinned tabs, set apart once there's something in them or to drop in them. Closes as soon as what
	// was dragged is dropped, along with it moving into its spot.
	const dragging = useDragging();
	const droppable = useDraggedKind() !== undefined;
	const showShared = (dragging && droppable) || rows.shared.length > 0;
	const props: SectionProps = {
		dashboards,
		visible,
		collapsed,
		selection,
		allRows: rows,
		showShared,
		onClick: (event) => {
			if (isEmptySpace(event.target)) {
				selection.clear();
			}
		},
		onDoubleClick: (event) => {
			if (isEmptySpace(event.target)) {
				newDashboard(router, 'bottom');
			}
		},
	};
	return (
		<AppContextMenu
			items={(target) => menuItems(target.closest('[data-shared-section]') !== null)}
			label="Dashboard section actions"
			triggerXstyle={styles.sections}
		>
			{/* Dragged dashboards, folders, and panes are dropped by `DragProvider` */}
			<SharedDashboards {...props} rows={rows.shared} />
			<LocalDashboards {...props} rows={rows.local} />
		</AppContextMenu>
	);
}

type SectionProps = {
	/** Every dashboard in sidebar order, including ones in collapsed folders */
	dashboards: Dashboard[];
	/** The dashboards outside collapsed folders, which ⌘1-⌘9 switch to */
	visible: Dashboard[];
	collapsed: ReadonlySet<string>;
	selection: DashboardSelection;
	/** The rows of both sections, which Move to lists */
	allRows: { local: SidebarRow[]; shared: SidebarRow[] };
	/** Whether the shared dashboards' heading and the line under them show */
	showShared: boolean;
	onClick: (event: MouseEvent) => void;
	onDoubleClick: (event: MouseEvent) => void;
};

// The rows share one list for dragging. Follow the last child, including rows still animating out.
function measureFolderBoxes(list: HTMLUListElement | null) {
	if (!list) {
		return;
	}
	const folders = list.querySelectorAll<HTMLElement>('[data-folder-id]');
	const heights = Array.from(folders, (folder) => {
		const depth = Number(folder.dataset['depth'] ?? 0);
		let last = folder;
		for (let next = folder.nextElementSibling; next instanceof HTMLElement; next = next.nextElementSibling) {
			// Dragged rows and removed placeholders no longer take up space in the list.
			if (next.offsetParent !== folder.offsetParent || next.matches(':popover-open')) {
				continue;
			}
			if (Number(next.dataset['depth'] ?? 0) <= depth) {
				break;
			}
			last = next;
		}
		if (last === folder) {
			return '';
		}
		// oxlint-disable-next-line unicorn/prefer-number-coercion -- Computed margins have a "px" suffix.
		const margin = Number.parseFloat(getComputedStyle(last).marginBottom);
		const height = last.offsetTop + last.offsetHeight + margin - folder.offsetTop;
		// Leave the outer folder's bottom padding outside a nested highlight.
		return depth > 0 && last.matches('[data-box~="end"]') ? `calc(${height}px - var(--spacing-1))` : `${height}px`;
	});
	folders.forEach((folder, index) => folder.style.setProperty('--folder-height', heights[index]!));
}

function useSectionItems(
	{ dashboards, visible, collapsed, selection, allRows, rows }: SectionProps & { rows: SidebarRow[] },
	shared: boolean,
) {
	const router = useRouter();
	const listRef = useRef<HTMLUListElement>(null!);
	const measure = () => measureFolderBoxes(listRef.current);
	useResizeObserver({ ref: listRef, onResize: measure });
	useLayoutEffect(measure);
	const placeholderRef = useRef<HTMLLIElement>(null);
	const openPath = useOpenPath(rows);
	// Dashboards, folders, and panes dropped anywhere on the section move where the pointer is
	const { ref, drop, dropRows, dragged, crossing, hidden, dropped } = useSectionDrop(
		listRef,
		placeholderRef,
		shared,
		rows,
		collapsed,
	);
	const byId = new Map(dashboards.map((dashboard) => [dashboard.id, dashboard]));
	// Dragged rows stay rendered, since dnd-kit moves their element, but aren't counted as places to drop
	const shown = visibleRows(rows, collapsed, hidden);
	const dropIndexes = new Map(dropRows.map((row, index) => [row, index]));
	const shortcutIndexes = new Map(visible.map((dashboard, index) => [dashboard, index]));
	// Drops into a folder highlight the folder instead
	const placeholder = dragged && drop?.into === undefined ? drop : undefined;
	const before = placeholder && dropRows[placeholder.index];
	const placeholderAt = placeholder && (before ? shown.indexOf(before) : shown.length);
	const { boxes, boxAt, hover } = useFolderBoxes({
		shown,
		dropRows,
		collapsed,
		placeholder,
		dropInto: drop?.into,
		dragging: dragged !== undefined,
	});
	const rowItems = shown.map((row) =>
		rowElement(row, {
			box: boxAt(row, dropIndexes.get(row)),
			shared,
			collapsed,
			openPath,
			dropInto: drop?.into,
			rowIndex: dropIndexes.get(row),
			appear: !dropped,
			dashboard: byId.get(row.id),
			dashboards,
			shortcutIndexes,
			selection,
			allRows,
			router,
		}),
	);
	const items =
		dragged && placeholder && placeholderAt !== undefined
			? rowItems.toSpliced(
					placeholderAt,
					0,
					<DropPlaceholder
						// Keyed by the row it's before, so moving it adds a new one instead of React moving the rows between,
						// which would take the dragged one out of the top layer dnd-kit shows it in
						key={`drop-placeholder-${before?.id ?? ''}`}
						ref={(element) => {
							placeholderRef.current = element;
							// The one it replaces is removed after it's added
							return () => {
								if (placeholderRef.current === element) {
									placeholderRef.current = null;
								}
							};
						}}
						dragged={dragged}
						shared={shared}
						crossing={crossing}
						depth={placeholder.depth}
						box={boxes[placeholder.index]}
						active
					/>,
				)
			: rowItems;
	// Shown with the Shared heading, see `SharedHeading`
	const hint = rows.length === 0 && drop === undefined && dragged ? { dragged, crossing } : undefined;
	const labeled = shared && !dragged ? withCollectionLabels(shown, items) : items;
	return {
		ref,
		listRef,
		items: (
			<AnimatePresence initial={false} custom={foldingRows(rows, shown, hidden)}>
				{labeled}
			</AnimatePresence>
		),
		hint,
		hover,
	};
}

// Exiting rows keep their old indexes. Subtract the first child index to keep each label in place as the list shrinks.
function foldingRows(rows: SidebarRow[], shown: SidebarRow[], hidden: string | undefined) {
	if (hidden !== undefined || shown.length === rows.length) {
		return undefined;
	}
	const starts = new Map<string, number>();
	let index = 0;
	for (const row of rows) {
		if (row === shown[index]) {
			index++;
		} else {
			starts.set(row.id, index);
		}
	}
	return starts;
}

function withCollectionLabels(shown: readonly SidebarRow[], items: readonly ReactNode[]) {
	if (new Set(shown.map((row) => row.scope)).size < 2) {
		return items;
	}
	return shown.flatMap((row, index) => {
		const item = items[index];
		if (row.scope === shown[index - 1]?.scope) {
			return [item];
		}
		const label = isGuest(row.scope) ? 'Robot guest' : isCloudScope(row.scope) ? 'Team' : 'Robot only';
		return [<SectionLabel key={`collection-${row.scope}`} label={label} />, item];
	});
}

/**
 * The boxes drawn around expanded folders, for each of `dropRows` and the drop `placeholder` before
 * `dropRows[placeholder.index]`, and the list's hover handlers. Dragged rows in `shown` left their spot, so they're
 * in no box. A nested folder's box shows while the pointer is in it, or while dragging, when it's `dropInto`.
 */
function useFolderBoxes({
	shown,
	dropRows,
	collapsed,
	placeholder,
	dropInto,
	dragging,
}: {
	shown: readonly SidebarRow[];
	dropRows: readonly SidebarRow[];
	collapsed: ReadonlySet<string>;
	placeholder: { index: number; depth: number } | undefined;
	dropInto: string | undefined;
	dragging: boolean;
}) {
	const [hovered, setHovered] = useState<string>();
	const expanded = (row: SidebarRow) => row.kind === 'folder' && !collapsed.has(row.id);
	const entries = dropRows.map((row) => ({
		depth: row.depth,
		folderId: expanded(row) ? row.id : undefined,
		color: row.kind === 'folder' ? row.folder.color : undefined,
	}));
	if (placeholder) {
		entries.splice(placeholder.index, 0, { depth: placeholder.depth, folderId: undefined, color: undefined });
	}
	const boxes = folderBoxes(entries, dragging ? dropInto : hovered);
	// The nearest colored folder around each row, or the row itself, whose color its selection takes
	const byId = new Map(shown.map((row) => [row.id, row]));
	const accent = (row: SidebarRow | undefined): number | undefined => {
		let folder = row?.kind === 'folder' ? row : byId.get(row?.parentId ?? '');
		while (folder?.kind === 'folder' && folder.folder.color === undefined) {
			folder = byId.get(folder.parentId ?? '');
		}
		return folder?.kind === 'folder' ? folder.folder.color : undefined;
	};
	/** The boxes `row` is in, given its `index` in `dropRows`, unset while it's dragged */
	const boxAt = (row: SidebarRow, index: number | undefined): RowBox => ({
		...(index === undefined
			? { top: undefined, nested: undefined }
			: boxes[placeholder && index >= placeholder.index ? index + 1 : index]!),
		accent: accent(row),
	});
	// Set only when the folder changes, so the rows don't render for each one the pointer passes over
	const hover = {
		onPointerOver: (event: PointerEvent<HTMLUListElement>) => {
			if (event.pointerType === 'touch' || !(event.target instanceof Element)) {
				return;
			}
			const index = event.target.closest<HTMLElement>('[data-row-index]')?.dataset['rowIndex'];
			const row = index === undefined ? undefined : dropRows[Number(index)];
			const folder = row && (expanded(row) ? row : shown.find((other) => other.id === row.parentId));
			setHovered(folder && folder.depth > 0 ? folder.id : undefined);
		},
		onPointerLeave: () => setHovered(undefined),
	};
	return { boxes, boxAt, hover };
}

/**
 * Where each of `entries` is in the boxes drawn around expanded folders: every top-level one, and `nestedId`, a nested
 * one that's hovered or dropped into. `folderId` is set for expanded folders, and boxes take their folder's `color`.
 */
function folderBoxes(
	entries: readonly { depth: number; folderId: string | undefined; color: number | undefined }[],
	nestedId: string | undefined,
): RowBox[] {
	const parts = (starts: (entry: (typeof entries)[number]) => boolean) => {
		let boxDepth: number | undefined;
		let color: number | undefined;
		return entries.map((entry, index): BoxPart | undefined => {
			if (boxDepth !== undefined && entry.depth <= boxDepth) {
				boxDepth = undefined;
			}
			const start = boxDepth === undefined && starts(entry);
			if (start) {
				boxDepth = entry.depth;
				color = entry.color;
			}
			if (boxDepth === undefined) {
				return undefined;
			}
			const next = entries[index + 1];
			const end = next === undefined || next.depth <= boxDepth;
			return {
				edge: start ? (end ? 'start end' : 'start') : end ? 'end' : 'middle',
				color,
			};
		});
	};
	const top = parts((entry) => entry.depth === 0 && entry.folderId !== undefined);
	const nested = parts((entry) => nestedId !== undefined && entry.folderId === nestedId);
	return entries.map((_, index) => ({ top: top[index], nested: nested[index] }));
}

/** The folders around the open dashboard */
function useOpenPath(rows: readonly SidebarRow[]): readonly string[] {
	const pathname = useLocation({ select: (location) => location.pathname });
	const openId = pathname.startsWith('/dashboards/') ? pathname.slice('/dashboards/'.length) : undefined;
	return openId === undefined ? [] : folderPath(rows, openId);
}

/** A folder or dashboard in a section */
function rowElement(
	row: SidebarRow,
	context: {
		box: RowBox | undefined;
		shared: boolean;
		collapsed: ReadonlySet<string>;
		/** Folders around the open dashboard */
		openPath: readonly string[];
		/** The folder something's dragged into */
		dropInto: string | undefined;
		rowIndex: number | undefined;
		appear: boolean;
		dashboard: Dashboard | undefined;
		dashboards: Dashboard[];
		shortcutIndexes: ReadonlyMap<Dashboard, number>;
		selection: DashboardSelection;
		allRows: SectionProps['allRows'];
		router: ReturnType<typeof useRouter>;
	},
): ReactNode {
	const { shared, collapsed, rowIndex, appear, dashboard } = context;
	const moveTo = (kind: 'dashboards' | 'folder') =>
		moveToMenu({ router: context.router, rows: context.allRows, ids: [row.id], kind });
	if (row.kind === 'folder') {
		const inside = new Set(descendants(shared ? context.allRows.shared : context.allRows.local, row.id));
		return (
			<FolderItem
				key={row.id}
				row={row}
				box={context.box}
				dashboards={context.dashboards.filter((other) => inside.has(other.id))}
				moveTo={moveTo('folder')}
				shared={shared}
				collapsed={collapsed.has(row.id)}
				active={collapsed.has(row.id) && context.openPath.includes(row.id)}
				dropTarget={context.dropInto === row.id}
				rowIndex={rowIndex}
				appear={appear}
			/>
		);
	}
	return (
		dashboard && (
			<DashboardItem
				key={row.id}
				dashboard={dashboard}
				row={row}
				box={context.box}
				dashboards={context.dashboards}
				shortcutIndex={context.shortcutIndexes.get(dashboard) ?? -1}
				rowIndex={rowIndex}
				selection={context.selection}
				moveTo={moveTo('dashboards')}
				// Dashboards dropped here show up in full in the placeholder's spot
				appear={appear}
			/>
		)
	);
}

/**
 * The Shared heading, with a hint to drop in the section while it's empty. Fades in place as its space opens and closes,
 * so the dashboards below slide off and over it instead of it being cut off at the top. Animates as a whole so its parts
 * don't slide over each other.
 */
function SharedHeading({ hint }: { hint: { dragged: DraggedKind; crossing: boolean } | undefined }) {
	const resize = useMotionTransition({ duration: duration.mediumMin, ease: easing.move });
	const enter = useMotionTransition({ duration: duration.fastMax, ease: easing.entrance });
	// With the exit curve, so it's still visible while its space closes
	const fade = useMotionTransition({ duration: duration.fastMax, ease: easing.exit });
	return (
		<m.div
			{...stylex.props(styles.headingClip)}
			// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Moves the dashboards below
			initial={{ height: 0 }}
			// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Moves the dashboards below
			animate={{ height: 'auto', transition: resize }}
			// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Moves the dashboards below
			exit={{ height: 0, transition: resize }}
		>
			<m.div
				initial={{ opacity: 0 }}
				animate={{ opacity: 1, transition: enter }}
				exit={{ opacity: 0, transition: fade }}
			>
				<SectionLabel label="Shared" onContextMenu={stopPropagation} onTouchStart={stopPropagation}>
					<SharingStatus />
				</SectionLabel>
				{hint && (
					<SidebarMenu>
						<DropPlaceholder dragged={hint.dragged} shared crossing={hint.crossing} active={false} />
					</SidebarMenu>
				)}
			</m.div>
		</m.div>
	);
}

/** Above the other dashboards, like a browser's pinned tabs */
function SharedDashboards(props: SectionProps & { rows: SidebarRow[] }) {
	const { ref, listRef, items, hint, hover } = useSectionItems(props, true);
	const dragging = useDragging();

	return (
		<SidebarGroup
			ref={ref}
			data-shared-section=""
			xstyle={styles.shared}
			onClick={props.onClick}
			onDoubleClick={props.onDoubleClick}
			onContextMenu={preserveRowMenu}
			onTouchStart={preserveRowMenu}
		>
			<LazyMotion features={domAnimation} strict>
				<AnimatePresence initial={false}>
					{props.showShared && <SharedHeading key="heading" hint={hint} />}
				</AnimatePresence>
				<SidebarMenu ref={listRef} xstyle={dragging && styles.dragging} {...hover}>
					{items}
				</SidebarMenu>
			</LazyMotion>
		</SidebarGroup>
	);
}

function LocalDashboards(props: SectionProps & { rows: SidebarRow[] }) {
	const router = useRouter();
	const { ref, listRef, items, hover } = useSectionItems(props, false);
	const dragging = useDragging();
	const { dashboardId } = useParams({ strict: false });
	const local = props.dashboards.filter((dashboard) => !dashboard.shared);
	const others = local.filter((dashboard) => dashboard.id !== dashboardId);
	const folders = props.rows.flatMap((row) => (row.kind === 'folder' ? [{ id: row.id, scope: row.scope }] : []));
	// Keeps the open dashboard until it's the last one left, so a second click closes it too
	const closeAll = () =>
		closeItems(
			(others.length > 0 ? others : local).map((dashboard) => dashboard.id),
			folders,
		);
	// An embed's host can keep its dashboards from changing, see the embedding spec
	const editable = useEditableDashboards();
	const canCloseAll = editable && (local.length > 0 || folders.length > 0);

	return (
		<SidebarGroup
			ref={ref}
			xstyle={styles.local}
			onClick={props.onClick}
			onDoubleClick={props.onDoubleClick}
			onContextMenu={preserveRowMenu}
			onTouchStart={preserveRowMenu}
		>
			<DashboardsDivider line={props.showShared} onCloseAll={canCloseAll ? closeAll : undefined} />
			{/* Tooltips and previews would open on the dashboards the pointer passes over */}
			<SidebarMenu ref={listRef} xstyle={dragging && styles.dragging} {...hover}>
				{editable && (
					<SidebarMenuItem>
						<SidebarMenuButton
							xstyle={styles.newDashboard}
							tooltip={<TooltipLabel label="New dashboard" shortcut={shortcuts.newDashboard} />}
							onClick={() => newDashboard(router)}
						>
							<PlusIcon />
							<span>New dashboard</span>
						</SidebarMenuButton>
					</SidebarMenuItem>
				)}
				<LazyMotion features={domAnimation} strict>
					{items}
				</LazyMotion>
			</SidebarMenu>
		</SidebarGroup>
	);
}

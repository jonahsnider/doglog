import { colorVars, radiusVars } from '@astryxdesign/core/theme/tokens.stylex';
import { Feedback } from '@dnd-kit/dom';
import { useDraggable } from '@dnd-kit/react';
import * as stylex from '@stylexjs/stylex';
import { type RegisteredRouter, useRouter } from '@tanstack/react-router';
import { isGuest } from '@/dashboards/scope';
import { useSelector } from '@tanstack/react-store';
import ChevronDownIcon from 'lucide-react/icons/chevron-down';
import ChevronRightIcon from 'lucide-react/icons/chevron-right';
import { m, useIsPresent } from 'motion/react';
import { useState } from 'react';
import { AppContextMenu, type MenuEntry } from '@/components/app-context-menu';
import { closeFolders, type Dashboard, lockDashboards, openIdsIn, type SidebarRow } from '@/dashboards/dashboards';
import { dashboardSensors, type FolderDragData, folderDragType } from '@/dashboards/drag';
import { renameFolder, setFolderCollapsed, setFolderColor, ungroupFolder } from '@/dashboards/folders';
import { canEditDashboards } from '@/embed/options';
import { chartCount } from '@doglog/dashboards/theme/choices';
import { seriesColor } from '@/widgets/series-color';
import { duration, easing, useMotionTransition } from '@/lib/motion';
import { useRowExit } from '@/sidebar/use-row-exit';
import { DashboardOptions } from '@/sidebar/dashboard-options';
import { newDashboardIn, newFolder, renamingFolderStore } from '@/sidebar/folder-actions';
import { RenameInput } from '@/sidebar/rename-input';
import { type RowBox, SidebarMenuButton, SidebarMenuItem } from '@/sidebar/sidebar-ui';

const MotionSidebarMenuItem = m.create(SidebarMenuItem);

const styles = stylex.create({
	// Only fills the row while it covers another row or is dragged, like dashboards
	row: {
		borderRadius: radiusVars['--radius-element'],
		backgroundColor: 'var(--row-cover)',
	},
	dragged: {
		backgroundColor: colorVars['--color-background-body'],
	},
});

type FolderRow = Extract<SidebarRow, { kind: 'folder' }>;

function folderMenu({
	router,
	row,
	dashboards,
	moveTo,
	rename,
}: {
	router: RegisteredRouter;
	row: FolderRow;
	dashboards: readonly Dashboard[];
	moveTo: MenuEntry;
	rename: () => void;
}): MenuEntry[] {
	const inFolder = { parentId: row.id, afterId: undefined };
	// Unlocks when any are locked, so a partly locked folder is unlocked all at once
	const anyLocked = dashboards.some((dashboard) => dashboard.locked === true);
	return [
		{
			label: 'Color',
			colors: Array.from({ length: chartCount }, (_, index) => ({
				label: `Color ${index + 1}`,
				color: seriesColor(index),
			})),
			picked: row.folder.color,
			onPick: (color) => {
				// An embed's host can keep dashboards from changing
				if (canEditDashboards()) {
					setFolderColor(row.scope, row.id, color);
				}
			},
		},
		{ label: 'Rename', onSelect: rename },
		{
			label: anyLocked ? 'Unlock dashboards' : 'Lock dashboards',
			disabled: dashboards.length === 0,
			onSelect: () =>
				lockDashboards(
					dashboards.map((dashboard) => dashboard.id),
					!anyLocked,
				),
		},
		'separator',
		{
			label: 'New dashboard',
			disabled: isGuest(row.scope),
			onSelect: () => newDashboardIn(router, { scope: row.scope, placement: inFolder }),
		},
		{
			label: 'New folder',
			onSelect: () => {
				newFolder(row.scope, inFolder);
			},
		},
		moveTo,
		'separator',
		{
			label: 'Ungroup dashboards',
			accessKey: 'Backspace',
			onSelect: () => {
				// An embed's host can keep dashboards from changing
				if (canEditDashboards()) {
					ungroupFolder(row.scope, openIdsIn(row.scope), row.id);
				}
			},
		},
		{ label: 'Close folder', onSelect: () => closeFolders(row.scope, [row.id]) },
	];
}

/**
 * A folder in the sidebar, which expands or collapses when clicked. It can be dragged to move it with everything in
 * it, and dashboards dropped on it move into it.
 */
export function FolderItem({
	row,
	box,
	dashboards,
	moveTo,
	shared,
	collapsed,
	active,
	dropTarget,
	rowIndex,
	appear,
}: {
	row: FolderRow;
	box: RowBox | undefined;
	/** The dashboards in it, including in its folders */
	dashboards: readonly Dashboard[];
	/** Its Move to submenu */
	moveTo: MenuEntry;
	shared: boolean;
	collapsed: boolean;
	/** Collapsed while holding the open dashboard */
	active: boolean;
	/** Whatever is dragged would move into it */
	dropTarget: boolean;
	/** Lets `useSectionDrop()` find where something dropped goes, unset while it's dragged */
	rowIndex: number | undefined;
	/** Whether it slides in when added, instead of showing up in full in place of the drop placeholder */
	appear: boolean;
}) {
	const router = useRouter();
	const present = useIsPresent();
	const justMade = useSelector(renamingFolderStore) === row.id;
	const [renamingState, setRenaming] = useState(false);
	const renaming = renamingState || justMade;
	const [item, setItem] = useState<HTMLElement | null>(null);
	const { handleRef, isDragSource } = useDraggable<FolderDragData>({
		// Left out while renaming, like dashboards, see `useDashboardDrag()`
		element: renaming ? undefined : (item ?? undefined),
		id: `folder-${row.id}`,
		type: folderDragType,
		data: { folderId: row.id, shared, scope: row.scope, depth: row.depth },
		sensors: dashboardSensors,
		// Leaves its spot while dragged, so only the drop placeholder shows where it goes
		plugins: [Feedback.configure({ feedback: 'move' })],
		disabled: renaming || !present,
	});
	const transition = useMotionTransition({ duration: duration.fastMax, ease: easing.entrance });
	const exitTransition = useMotionTransition({ duration: duration.exit, ease: easing.exit });
	const afterEntry = { type: false as const, delay: transition.duration ?? 0 };
	const rowExit = useRowExit(row.id, rowIndex, present, isDragSource, exitTransition);
	const menuItems = folderMenu({ router, row, dashboards, moveTo, rename: () => setRenaming(true) });
	const stopRenaming = () => {
		setRenaming(false);
		if (justMade) {
			renamingFolderStore.set(undefined);
		}
	};

	return (
		<MotionSidebarMenuItem
			ref={setItem}
			depth={row.depth}
			box={box}
			data-row-index={rowIndex}
			inert={!present}
			data-exiting={present ? undefined : ''}
			folding={rowExit.folding}
			data-folder-id={row.id}
			// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Moves the rows below
			initial={appear && { height: 0, '--row-collapse': 1, zIndex: 1, '--row-cover': 'var(--row-cover-color)' }}
			// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Moves the rows below
			animate={{ height: 'auto', '--row-collapse': 0, opacity: 1, zIndex: 'auto', '--row-cover': 'transparent' }}
			// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Moves the rows below
			exit={{ height: 0, '--row-collapse': 1, opacity: rowExit.opacity, transition: rowExit.transition }}
			transition={{ ...transition, zIndex: afterEntry, '--row-cover': afterEntry }}
		>
			<AppContextMenu items={menuItems} label="Folder actions" disabled={renaming}>
				<div {...stylex.props(styles.row, isDragSource && styles.dragged)}>
					{renaming ? (
						<RenameInput
							label="Folder name"
							initialName={row.folder.name}
							icon={collapsed ? ChevronRightIcon : ChevronDownIcon}
							onSave={(name) => {
								// An embed's host can keep dashboards from changing
								if (canEditDashboards()) {
									renameFolder(row.scope, row.id, name);
								}
							}}
							onDone={stopRenaming}
						/>
					) : (
						<>
							<SidebarMenuButton
								ref={handleRef}
								isActive={active}
								isHighlighted={dropTarget}
								// A nested folder's box shows instead
								hasHoverFill={false}
								aria-expanded={!collapsed}
								// Expanded folders aren't open menus, see `sidebar-ui.css`
								data-folder-toggle=""
								// Double-clicking expands and collapses it again instead of renaming it, like a browser's tab groups
								onClick={() => setFolderCollapsed(row.id, !collapsed)}
								tooltip={row.folder.name}
							>
								<ChevronRightIcon
									style={row.folder.color === undefined ? undefined : { color: seriesColor(row.folder.color) }}
								/>
								<span>{row.folder.name}</span>
							</SidebarMenuButton>
							<DashboardOptions items={menuItems} hidden={false} label="Folder options" />
						</>
					)}
				</div>
			</AppContextMenu>
		</MotionSidebarMenuItem>
	);
}

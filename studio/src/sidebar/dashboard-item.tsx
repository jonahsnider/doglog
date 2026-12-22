// oxlint-disable max-lines -- A dashboard's row, its menu, and its preview share the row's state
import type { Hotkey } from '@tanstack/react-hotkeys';
import { type RegisteredRouter, useLocation, useRouter } from '@tanstack/react-router';
import LayoutDashboardIcon from 'lucide-react/icons/layout-dashboard';
import { m, useIsPresent } from 'motion/react';
import { duration, easing, useMotionTransition } from '@/lib/motion';
import { useLayoutEffect, useRef, useState } from 'react';
import { useSidebar } from '@/sidebar/sidebar-context';
import { useHoverCard } from '@astryxdesign/core/HoverCard';
import { colorVars, radiusVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { AppContextMenu, type MenuAction, type MenuEntry } from '@/components/app-context-menu';
import { DashboardLock } from '@/sidebar/dashboard-lock';
import { useRowExit } from '@/sidebar/use-row-exit';
import { DashboardOptions } from '@/sidebar/dashboard-options';
import { newFolderWithDashboards } from '@/sidebar/folder-actions';
import { useDashboardCopyItems } from '@/sidebar/dashboard-copy-items';
import { TooltipLabel } from '@/components/tooltip-label';
import { DashboardPreview } from '@/dashboards/dashboard-preview';
import { Shortcut } from '@/components/shortcut';
import { dashboardShortcut, shortcuts, useShortcutHint } from '@/commands/commands';
import { dropLanding } from '@/sidebar/drag';
import { useDashboardDrag } from '@/sidebar/dashboard-drag';
import { dashboardName, mainWidgetType, suggestDashboardName } from '@doglog/dashboards/dashboards/label';
import { widgetIcons } from '@/widgets/icons';
import {
	type Dashboard,
	getDashboard,
	lockDashboards,
	renameDashboard,
	type SidebarRow,
} from '@/dashboards/dashboards';
import { closeDashboards } from '@/dashboards/close-dashboards';
import type { DashboardSelection } from '@/sidebar/selection';
import { DashboardPresence } from '@/sharing/presence-avatars';
import { prerenderProps } from '@/dashboards/prerender';
import { RenameInput } from '@/sidebar/rename-input';
import { type RowBox, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem } from '@/sidebar/sidebar-ui';

const MotionSidebarMenuItem = m.create(SidebarMenuItem);

const styles = stylex.create({
	// Only fills the row while it covers another row or is dragged. Otherwise the sidebar paints the surface.
	row: {
		borderRadius: radiusVars['--radius-element'],
		backgroundColor: 'var(--row-cover)',
	},
	dragged: {
		backgroundColor: colorVars['--color-background-body'],
	},
});

function ItemEnd({
	dashboard,
	active,
	shortcut,
	menuItems,
}: {
	dashboard: Dashboard;
	active: boolean;
	shortcut: Hotkey | undefined;
	menuItems: readonly MenuEntry[];
}) {
	const showShortcut = useShortcutHint(shortcut);
	return (
		<>
			{dashboard.locked === true && !showShortcut && <DashboardLock dashboardId={dashboard.id} active={active} />}
			<DashboardOptions items={menuItems} hidden={showShortcut} />
			{showShortcut && shortcut !== undefined && (
				<SidebarMenuBadge>
					<Shortcut hotkey={shortcut} />
				</SidebarMenuBadge>
			)}
		</>
	);
}

function dashboardMenu({
	dashboard,
	dashboards,
	selection,
	router,
	copy,
	moveTo,
	rename,
}: {
	dashboard: Dashboard;
	dashboards: Dashboard[];
	selection: DashboardSelection;
	router: RegisteredRouter;
	copy: (MenuAction | 'separator')[];
	moveTo: MenuEntry;
	rename: () => void;
}): MenuEntry[] {
	// Includes dashboards in collapsed folders
	const index = dashboards.indexOf(dashboard);
	const closeOthers = () => closeDashboards(dashboards.filter((other) => other !== dashboard).map((other) => other.id));
	const closeBelow = () => closeDashboards(dashboards.slice(index + 1).map((other) => other.id));
	const locked = dashboard.locked === true;
	return [
		// A locked dashboard keeps its name, see the dashboards spec
		...(locked ? [] : [{ label: 'Rename', onSelect: rename }]),
		{ label: 'Duplicate', onSelect: () => selection.duplicate([dashboard.id]) },
		{
			label: locked ? 'Unlock dashboard' : 'Lock dashboard',
			onSelect: () => lockDashboards([dashboard.id], !locked),
		},
		'separator',
		{
			label: 'New folder with dashboard',
			shortcut: shortcuts.newFolderWithDashboards,
			onSelect: () => newFolderWithDashboards(router, [dashboard.id]),
		},
		moveTo,
		...copy,
		'separator',
		{
			label: 'Close',
			shortcut: shortcuts.closeDashboard,
			onSelect: () => closeDashboards([dashboard.id]),
		},
		// Disabled rather than hidden like in a browser's tab menu, so the close actions don't shift
		{ label: 'Close other dashboards', disabled: dashboards.length === 1, onSelect: closeOthers },
		{ label: 'Close dashboards below', disabled: index === dashboards.length - 1, onSelect: closeBelow },
	];
}

/** Whether it's a single empty pane */
function isEmpty(dashboard: Dashboard): boolean {
	return dashboard.layout.kind === 'pane' && dashboard.layout.widget === undefined;
}

/** Start at the previous card's current position, even mid-move or after a viewport flip. */
function movePreview(trigger: HTMLElement, cardId: string, previousId: string) {
	const card = trigger.ownerDocument.querySelector<HTMLElement>(`#${CSS.escape(cardId)}`);
	const previous = trigger.closest('[data-sidebar="sidebar"]')?.querySelector('.dashboard-preview-hover:popover-open');
	if (!card || !previous) {
		return undefined;
	}

	// Measure at rest, before the entrance animation shifts and scales the card.
	card.style.animation = 'none';
	const from = previous.getBoundingClientRect();
	const to = card.getBoundingClientRect();
	card.style.setProperty('--preview-offset', `${from.x - to.x}px ${from.y - to.y}px`);
	card.dataset['previewSwitch'] = '';
	card.style.removeProperty('animation');
	return getDashboard(previousId)?.layout;
}

/**
 * The hover card previewing a dashboard's layout. Only previews other dashboards, the selected one is already on
 * screen. A single empty pane has nothing to preview.
 */
function useDashboardPreview(
	dashboard: Dashboard,
	name: string,
	{
		present,
		active,
		isDragSource,
		clipped,
	}: { present: boolean; active: boolean; isDragSource: boolean; clipped: boolean },
) {
	const { collapsed, hoveredDashboard, setHoveredDashboard } = useSidebar();
	const trigger = useRef<HTMLElement | null>(null);
	const [tooltipHovered, setTooltipHovered] = useState(false);
	const [previewHovered, setPreviewHovered] = useState(false);
	const [previousLayout, setPreviousLayout] = useState<Dashboard['layout']>();
	const hovering = tooltipHovered || previewHovered;
	const replaced = hovering && hoveredDashboard !== undefined && hoveredDashboard !== dashboard.id;

	// Both layers stay open briefly across gaps. Keyboard focus should keep the next hover delay.
	function startHover() {
		if (trigger.current?.matches(':hover') !== true || !setHoveredDashboard) {
			return false;
		}
		setHoveredDashboard(dashboard.id);
		return true;
	}

	useLayoutEffect(() => {
		if (hovering) {
			return () => setHoveredDashboard?.((id) => (id === dashboard.id ? undefined : id));
		}
		return undefined;
	}, [hovering, dashboard.id, setHoveredDashboard]);

	const showTooltip = (collapsed || clipped) && !replaced;
	const delay = hoveredDashboard === undefined ? undefined : 0;
	// On the link itself rather than `<HoverCard>`, whose trigger would be the tooltip's wrapper, which has no box to anchor to.
	const preview = useHoverCard({
		delay,
		label: `${name} preview`,
		placement: 'end',
		alignment: 'start',
		isEnabled: present && !active && !isEmpty(dashboard),
		// `isEnabled` only prevents new hovers. Close the current card when another takes over or its row moves.
		isOpen: isDragSource || active || replaced ? false : undefined,
		onShow: () => {
			const hovered = startHover();
			setPreviewHovered(hovered);
			if (hovered && trigger.current && hoveredDashboard !== undefined && hoveredDashboard !== dashboard.id) {
				setPreviousLayout(movePreview(trigger.current, preview.id, hoveredDashboard));
			}
		},
		onHide: () => {
			setPreviewHovered(false);
			setPreviousLayout(undefined);
		},
	});

	return {
		...preview,
		className: previewHovered ? 'dashboard-preview dashboard-preview-hover' : 'dashboard-preview',
		previewHovered,
		previousLayout,
		tooltipHover: {
			delay,
			isOpen: showTooltip ? undefined : false,
			onOpenChange: (open: boolean) => setTooltipHovered(open && showTooltip && startHover()),
		},
		ref: (element: HTMLElement | null) => {
			trigger.current = element;
			preview.ref(element);
		},
	};
}

export function DashboardItem({
	dashboard,
	row,
	box,
	dashboards,
	shortcutIndex,
	rowIndex,
	selection,
	moveTo,
	appear,
}: {
	dashboard: Dashboard;
	/** Its row in the sidebar, which says how deep it is in folders */
	row: SidebarRow;
	box: RowBox | undefined;
	/** Every dashboard in sidebar order, including ones in collapsed folders */
	dashboards: Dashboard[];
	/** Position among the dashboards shown in the sidebar, which ⌘1-⌘9 switch to */
	shortcutIndex: number;
	/** Lets `useSectionDrop()` find where something dropped goes, unset while it's dragged */
	rowIndex: number | undefined;
	selection: DashboardSelection;
	/** Its Move to submenu */
	moveTo: MenuEntry;
	/** Whether it slides in when added, instead of showing up in full in place of the drop placeholder */
	appear: boolean;
}) {
	const router = useRouter();
	// Closed dashboards stay rendered while they slide away, but can't be selected or dragged
	const present = useIsPresent();
	const href = `/dashboards/${dashboard.id}`;
	// Follows navigations as soon as they start, so the selection changes in the same frame as the list. Only the
	// dashboards that open or close re-render.
	const active = useLocation({ select: (location) => location.pathname === href }) && present;
	const [renaming, setRenaming] = useState(false);
	const [landing] = useState(() => (appear ? undefined : dropLanding(dashboard.id)));
	const copy = useDashboardCopyItems(dashboard, router, active);
	const selected = selection.isSelected(dashboard);
	const { setItem, handleRef, isDragSource } = useDashboardDrag(
		dashboard,
		row,
		selected ? selection.ids : [dashboard.id],
		renaming,
		present,
	);
	const name = dashboardName(dashboard);
	// Long names fade out at the end, so the tooltip shows them in full. The label's width changes whenever the name
	// starts or stops fitting, ex. as the sidebar is resized. A ref callback, since renaming replaces the label.
	const [clipped, setClipped] = useState(false);
	const labelRef = (label: HTMLSpanElement) => {
		const observer = new ResizeObserver(() => setClipped(label.scrollWidth > label.clientWidth));
		observer.observe(label);
		return () => observer.disconnect();
	};
	const preview = useDashboardPreview(dashboard, name, { present, active, isDragSource, clipped });
	const transition = useMotionTransition({ duration: duration.fastMax, ease: easing.entrance });
	const exitTransition = useMotionTransition({ duration: duration.exit, ease: easing.exit });
	// Its spot closes along with the Shared heading when it was the last shared dashboard
	const collapse = useMotionTransition({ duration: duration.mediumMin, ease: easing.move });
	const afterEntry = { type: false as const, delay: transition.duration ?? 0 };
	const rowExit = useRowExit(row.id, rowIndex, present, isDragSource, { ...collapse, opacity: exitTransition });
	const shortcut = dashboardShortcut(shortcutIndex);
	const mainType = mainWidgetType(dashboard.layout);
	const Icon = mainType ? widgetIcons[mainType.id] : LayoutDashboardIcon;
	const menuItems = selected
		? selection.menuItems
		: dashboardMenu({ dashboard, dashboards, selection, router, copy, moveTo, rename: () => setRenaming(true) });

	return (
		<MotionSidebarMenuItem
			ref={setItem}
			depth={row.depth}
			box={box}
			data-row-index={rowIndex}
			inert={!present}
			data-exiting={present ? undefined : ''}
			folding={rowExit.folding}
			// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Moves the dashboards below
			initial={
				appear
					? { height: 0, '--row-collapse': 1, zIndex: 1, '--row-cover': 'var(--row-cover-color)' }
					: landing !== undefined && { zIndex: 1, '--row-cover': 'var(--row-cover-color)' }
			}
			// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Moves the dashboards below
			animate={{ height: 'auto', '--row-collapse': 0, opacity: 1, zIndex: 'auto', '--row-cover': 'transparent' }}
			// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Moves the dashboards below
			exit={{ height: 0, '--row-collapse': 1, opacity: rowExit.opacity, transition: rowExit.transition }}
			transition={{ ...transition, zIndex: afterEntry, '--row-cover': afterEntry }}
		>
			{/* The input keeps the browser's menu while renaming */}
			<AppContextMenu items={menuItems} label="Dashboard actions" disabled={renaming}>
				<m.div
					{...stylex.props(styles.row, isDragSource && styles.dragged)}
					// Dropped from elsewhere, it moves the rest of the way in from where it was dropped
					initial={landing !== undefined && { y: landing }}
					animate={{ y: '0%' }}
					exit={rowExit.folding === undefined ? { y: '-100%', transition: exitTransition } : undefined}
					transition={transition}
				>
					{renaming ? (
						<RenameInput
							label="Dashboard name"
							initialName={name}
							// A blank name goes back to the suggested one
							placeholder={suggestDashboardName(dashboard.layout)}
							icon={Icon}
							// An unchanged suggested name isn't saved, so it keeps following the dashboard's contents
							onSave={(newName) => renameDashboard(dashboard.id, newName)}
							onDone={() => setRenaming(false)}
						/>
					) : (
						<>
							<SidebarMenuButton
								href={href}
								isActive={active}
								isHighlighted={selected}
								onClick={(event) => {
									// Instead of opening the link in a new tab or window
									if (selection.click(event, dashboard)) {
										event.preventDefault();
									}
								}}
								ref={(element) => {
									handleRef(element);
									preview.ref(element);
								}}
								// Keeps the link a link, dnd-kit makes drag handles without a role into buttons
								role="link"
								// A locked dashboard keeps its name
								onDoubleClick={dashboard.locked === true ? undefined : () => setRenaming(true)}
								// Closes the dashboard like a browser tab, instead of opening the link in a new one
								onAuxClick={(event) => {
									if (event.button === 1) {
										event.preventDefault();
										closeDashboards([dashboard.id]);
									}
								}}
								{...prerenderProps(dashboard.id, active)}
								tooltip={
									<div data-dashboard-tooltip="">
										<TooltipLabel label={name} shortcut={shortcut} />
									</div>
								}
								data-preview-trigger={preview.previewHovered}
								tooltipHover={preview.tooltipHover}
							>
								<Icon />
								<span ref={labelRef} className="overflow-fade">
									{name}
								</span>
								{dashboard.shared && (
									<div data-dashboard-presence="" aria-hidden="true">
										<DashboardPresence dashboardId={dashboard.id} />
									</div>
								)}
							</SidebarMenuButton>
							{preview.renderHoverCard(
								<DashboardPreview
									href={href}
									name={name}
									layout={dashboard.layout}
									previousLayout={preview.previousLayout}
									onOpen={() => {
										selection.clear();
										preview.hide();
									}}
								/>,
								{ className: preview.className },
							)}
							<ItemEnd dashboard={dashboard} active={active} shortcut={shortcut} menuItems={menuItems} />
						</>
					)}
				</m.div>
			</AppContextMenu>
		</MotionSidebarMenuItem>
	);
}

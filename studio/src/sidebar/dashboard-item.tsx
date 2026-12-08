import type { Hotkey } from '@tanstack/react-hotkeys';
import { type RegisteredRouter, useLocation, useRouter } from '@tanstack/react-router';
import LayoutDashboardIcon from 'lucide-react/icons/layout-dashboard';
import { m, useIsPresent } from 'motion/react';
import { duration, easing, useMotionTransition } from '@/lib/motion';
import { useState } from 'react';
import { useHoverCard } from '@astryxdesign/core/HoverCard';
import { colorVars, radiusVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { AppContextMenu, type MenuAction } from '@/components/app-context-menu';
import { DashboardLock } from '@/sidebar/dashboard-lock';
import { DashboardOptions } from '@/sidebar/dashboard-options';
import { useDashboardCopyItems } from '@/sidebar/dashboard-copy-items';
import { TooltipLabel } from '@/components/tooltip-label';
import { DashboardPreview } from '@/dashboards/dashboard-preview';
import { Shortcut } from '@/components/shortcut';
import { dashboardShortcut, shortcuts, useShortcutHint } from '@/commands/commands';
import { moveDashboardToSection } from '@/dashboards/sharing';
import { dropLanding } from '@/sidebar/drag';
import { useDashboardSortable } from '@/sidebar/dashboard-sortable';
import { dashboardName, mainWidgetType } from '@/dashboards/label';
import { widgetIcons } from '@/widgets/icons';
import { type Dashboard, lockDashboards } from '@/dashboards/dashboards';
import { closeDashboards } from '@/dashboards/close-dashboards';
import type { DashboardSelection } from '@/sidebar/selection';
import { DashboardPresence } from '@/sharing/presence-avatars';
import { prerenderProps } from '@/dashboards/prerender';
import { RenameInput } from '@/sidebar/rename-input';
import { SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem } from '@/sidebar/sidebar-ui';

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
	menuItems: readonly (MenuAction | 'separator')[];
}) {
	const showShortcut = useShortcutHint(shortcut);
	return (
		<>
			{dashboard.locked === true && !showShortcut && <DashboardLock dashboardId={dashboard.id} active={active} />}
			{dashboard.shared && !showShortcut && (
				// Makes room for the menu button while the row is hovered or focused
				<SidebarMenuBadge data-hide-on-hover="">
					<DashboardPresence dashboardId={dashboard.id} />
				</SidebarMenuBadge>
			)}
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
	index,
	selection,
	router,
	copy,
	rename,
}: {
	dashboard: Dashboard;
	dashboards: Dashboard[];
	index: number;
	selection: DashboardSelection;
	router: RegisteredRouter;
	copy: (MenuAction | 'separator')[];
	rename: () => void;
}): (MenuAction | 'separator')[] {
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
		{
			label: dashboard.shared ? 'Make private' : 'Move to Shared',
			onSelect: () => {
				moveDashboardToSection(router, dashboard.id, !dashboard.shared);
			},
		},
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

/**
 * The hover card previewing a dashboard's layout. Only previews other dashboards, the selected one is already on
 * screen. A single empty pane has nothing to preview.
 */
function useDashboardPreview(
	dashboard: Dashboard,
	name: string,
	{ present, active, isDragSource }: { present: boolean; active: boolean; isDragSource: boolean },
) {
	// On the link itself rather than `<HoverCard>`, whose trigger would be the tooltip's wrapper, which has no box to anchor to.
	return useHoverCard({
		label: `${name} preview`,
		placement: 'end',
		alignment: 'start',
		isEnabled: present && !active && !isEmpty(dashboard),
		// Closed while the dashboard is dragged, since the trigger moves with the pointer and the preview would follow it.
		// Closed once it's selected too, since `isEnabled` only stops new hovers and leaves an open preview up.
		// Left uncontrolled otherwise, since a controlled `false` keeps hovering from opening it.
		isOpen: isDragSource || active ? false : undefined,
	});
}

export function DashboardItem({
	dashboard,
	dashboards,
	index,
	sectionIndex,
	selection,
	appear,
}: {
	dashboard: Dashboard;
	dashboards: Dashboard[];
	/** Position in the sidebar */
	index: number;
	/** Position among the shared dashboards or the others */
	sectionIndex: number;
	selection: DashboardSelection;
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
	const { setItem, handleRef, isDragSource, leavingMargin } = useDashboardSortable(
		dashboard,
		sectionIndex,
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
	const preview = useDashboardPreview(dashboard, name, { present, active, isDragSource });
	const transition = useMotionTransition({ duration: duration.fastMax, ease: easing.entrance });
	const exitTransition = useMotionTransition({ duration: duration.exit, ease: easing.exit });
	// Its spot closes along with the Shared heading when it was the last shared dashboard. Dashboards dragged out of their
	// section finish closing it, see `sidebar-ui.css`.
	const collapse = useMotionTransition({ duration: duration.mediumMin, ease: easing.move });
	const afterEntry = { type: false as const, delay: transition.duration ?? 0 };
	const exitMargin = leavingMargin === undefined ? '-0.25rem' : [leavingMargin, '-0.25rem'];
	// Dashboards dragged out of their section are hidden right away, so only the rest of their spot closes
	const rowExit = { ...collapse, opacity: isDragSource ? { duration: 0 } : exitTransition };
	const shortcut = dashboardShortcut(index);
	const mainType = mainWidgetType(dashboard.layout);
	const Icon = mainType ? widgetIcons[mainType.id] : LayoutDashboardIcon;
	const menuItems = selection.isSelected(dashboard)
		? selection.menuItems
		: dashboardMenu({ dashboard, dashboards, index, selection, router, copy, rename: () => setRenaming(true) });

	return (
		<MotionSidebarMenuItem
			ref={setItem}
			// Lets `useNewDashboardDrop()` find where a dropped pane goes
			data-dashboard-index={sectionIndex}
			// The new row covers its neighbor while it slides down. The negative margin cancels the gap at zero height.
			// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Moves the dashboards below
			initial={
				appear
					? { height: 0, marginBottom: '-0.25rem', zIndex: 1, '--row-cover': 'var(--color-background-body)' }
					: landing !== undefined && { zIndex: 1, '--row-cover': 'var(--color-background-body)' }
			}
			// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Moves the dashboards below
			animate={{ height: 'auto', marginBottom: '0rem', opacity: 1, zIndex: 'auto', '--row-cover': 'transparent' }}
			// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Moves the dashboards below
			exit={{ height: 0, marginBottom: exitMargin, opacity: 0, overflow: 'hidden', transition: rowExit }}
			transition={{ ...transition, zIndex: afterEntry, '--row-cover': afterEntry }}
		>
			{/* The input keeps the browser's menu while renaming */}
			<AppContextMenu items={menuItems} label="Dashboard actions" disabled={renaming}>
				<m.div
					{...stylex.props(styles.row, isDragSource && styles.dragged)}
					// Dropped from the other section, it moves the rest of the way in from where it was dropped
					initial={landing !== undefined && { y: landing }}
					animate={{ y: '0%' }}
					exit={{ y: '-100%', transition: exitTransition }}
					transition={transition}
				>
					{renaming ? (
						<RenameInput dashboard={dashboard} icon={Icon} onDone={() => setRenaming(false)} />
					) : (
						<>
							<SidebarMenuButton
								href={href}
								isActive={active}
								isHighlighted={selection.isSelected(dashboard)}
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
								tooltip={<TooltipLabel label={name} shortcut={shortcut} />}
								isTooltipEnabled={clipped}
							>
								<Icon />
								<span ref={labelRef}>{name}</span>
							</SidebarMenuButton>
							{preview.renderHoverCard(
								<DashboardPreview
									href={href}
									name={name}
									layout={dashboard.layout}
									onOpen={() => {
										selection.clear();
										preview.hide();
									}}
								/>,
							)}
							<ItemEnd dashboard={dashboard} active={active} shortcut={shortcut} menuItems={menuItems} />
						</>
					)}
				</m.div>
			</AppContextMenu>
		</MotionSidebarMenuItem>
	);
}

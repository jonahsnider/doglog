import { useEditableDashboards } from '@/embed/options';
import { colorVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useParams, useRouter } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import PlusIcon from 'lucide-react/icons/plus';
import { AnimatePresence, domAnimation, LazyMotion, m } from 'motion/react';
import { type MouseEvent, type SyntheticEvent, useRef } from 'react';
import { AppContextMenu, type MenuEntry } from '@/components/app-context-menu';
import { TooltipLabel } from '@/components/tooltip-label';
import { DropPlaceholder } from '@/sidebar/drop-placeholder';
import { SectionLabel } from '@/sidebar/section-label';
import { newDashboard, reopenDashboard, shortcuts } from '@/commands/commands';
import { closedStore, type Dashboard, deleteDashboards, useDashboards } from '@/dashboards/dashboards';
import { duration, easing, useMotionTransition } from '@/lib/motion';
import { DashboardItem } from '@/sidebar/dashboard-item';
import { DashboardsDivider } from '@/sidebar/dashboards-divider';
import { type DraggedKind, useDragged, useDragging, useMovingOut, useNewDashboardDrop } from '@/sidebar/drag';
import { type DashboardSelection, useDashboardSelection } from '@/sidebar/selection';
import { SharingStatus } from '@/sidebar/sharing-status';
import { SidebarGroup, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/sidebar/sidebar-ui';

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
	const selection = useDashboardSelection(dashboards);
	const canReopen = useSelector(closedStore, (groups) => groups.length > 0);
	const menuItems: MenuEntry[] = [
		{ label: 'New dashboard', shortcut: shortcuts.newDashboard, onSelect: () => newDashboard(router) },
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
	const droppable = useDragged(true) !== undefined;
	const showShared = (dragging && droppable) || dashboards.some((dashboard) => dashboard.shared);
	const props: SectionProps = {
		dashboards,
		selection,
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
		<AppContextMenu items={menuItems} label="Dashboard section actions" triggerXstyle={styles.sections}>
			{/* Dragged dashboards and panes are dropped by `DragProvider` */}
			<SharedDashboards {...props} />
			<LocalDashboards {...props} />
		</AppContextMenu>
	);
}

type SectionProps = {
	dashboards: Dashboard[];
	selection: DashboardSelection;
	/** Whether the shared dashboards' heading and the line under them show */
	showShared: boolean;
	onClick: (event: MouseEvent) => void;
	onDoubleClick: (event: MouseEvent) => void;
};

function useSectionItems({ dashboards, selection }: SectionProps, shared: boolean) {
	const listRef = useRef<HTMLUListElement>(null);
	const placeholderRef = useRef<HTMLLIElement>(null);
	// Panes dropped anywhere on the section move to a new dashboard, dashboards from the other section move here
	const { ref, dropIndex, dragged, dropped } = useNewDashboardDrop(listRef, placeholderRef, shared);
	// The dashboards below close the spot of one dragged to the other section, see `sidebar-ui.css`
	const movingOut = useMovingOut(shared) ? '' : undefined;
	const section = dashboards.filter((dashboard) => dashboard.shared === shared);
	const items = section.map((dashboard, sectionIndex) => (
		<DashboardItem
			key={dashboard.id}
			dashboard={dashboard}
			dashboards={dashboards}
			index={dashboards.indexOf(dashboard)}
			sectionIndex={sectionIndex}
			selection={selection}
			// Dashboards dropped here show up in full in the placeholder's spot
			appear={!dropped}
		/>
	));
	if (dragged && dropIndex !== undefined) {
		items.splice(
			dropIndex,
			0,
			<DropPlaceholder key="drop-placeholder" ref={placeholderRef} dragged={dragged} shared={shared} active />,
		);
	}
	// Shown with the Shared heading, see `SharedHeading`
	const hint = section.length === 0 && dropIndex === undefined ? dragged : undefined;
	return { ref, listRef, items, movingOut, hint };
}

/**
 * The Shared heading, with a hint to drop in the section while it's empty. Fades in place as its space opens and closes,
 * so the dashboards below slide off and over it instead of it being cut off at the top. Animates as a whole so its parts
 * don't slide over each other.
 */
function SharedHeading({ hint }: { hint: DraggedKind | undefined }) {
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
						<DropPlaceholder dragged={hint} shared active={false} />
					</SidebarMenu>
				)}
			</m.div>
		</m.div>
	);
}

/** Above the other dashboards, like a browser's pinned tabs */
function SharedDashboards(props: SectionProps) {
	const { ref, listRef, items, movingOut, hint } = useSectionItems(props, true);
	const dragging = useDragging();

	return (
		<SidebarGroup
			ref={ref}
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
				<SidebarMenu ref={listRef} xstyle={dragging && styles.dragging} data-moving-out={movingOut}>
					<AnimatePresence initial={false}>{items}</AnimatePresence>
				</SidebarMenu>
			</LazyMotion>
		</SidebarGroup>
	);
}

function LocalDashboards(props: SectionProps) {
	const router = useRouter();
	const { ref, listRef, items, movingOut } = useSectionItems(props, false);
	const dragging = useDragging();
	const { dashboardId } = useParams({ strict: false });
	const local = props.dashboards.filter((dashboard) => !dashboard.shared);
	const others = local.filter((dashboard) => dashboard.id !== dashboardId);
	// Keeps the open dashboard until it's the last one left, so a second click closes it too
	const closeAll = () => deleteDashboards((others.length > 0 ? others : local).map((dashboard) => dashboard.id));
	// An embed's host can keep its dashboards from changing, see the embedding spec
	const editable = useEditableDashboards();

	return (
		<SidebarGroup
			ref={ref}
			xstyle={styles.local}
			onClick={props.onClick}
			onDoubleClick={props.onDoubleClick}
			onContextMenu={preserveRowMenu}
			onTouchStart={preserveRowMenu}
		>
			<DashboardsDivider line={props.showShared} onCloseAll={local.length === 0 || !editable ? undefined : closeAll} />
			{/* Tooltips and previews would open on the dashboards the pointer passes over */}
			<SidebarMenu ref={listRef} xstyle={dragging && styles.dragging} data-moving-out={movingOut}>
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
					<AnimatePresence initial={false}>{items}</AnimatePresence>
				</LazyMotion>
			</SidebarMenu>
		</SidebarGroup>
	);
}

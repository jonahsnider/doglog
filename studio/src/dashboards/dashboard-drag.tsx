import { Icon } from '@astryxdesign/core/Icon';
import {
	colorVars,
	durationVars,
	easeVars,
	fontWeightVars,
	radiusVars,
	shadowVars,
	spacingVars,
	typeScaleVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import { pointerIntersection } from '@dnd-kit/collision';
import * as stylex from '@stylexjs/stylex';
import { effects } from '../effects.stylex';
import { useDragOperation, useDroppable } from '@dnd-kit/react';
import { useSelector } from '@tanstack/react-store';
import PanelLeftIcon from 'lucide-react/icons/panel-left';
import PanelRightIcon from 'lucide-react/icons/panel-right';
import { AnimatePresence, domAnimation, LazyMotion, m } from 'motion/react';
import { duration, easing, useMotionTransition } from '@/lib/motion';
import { dashboardDragType, isDashboardDrag, type SplitZoneData } from '@/dashboards/drag';
import { type Dashboard, useDashboards } from '@/dashboards/dashboards';
import { canJoinLayouts } from '@doglog/dashboards/panes/layout';
import { sidebarCollapsedStore, sidebarPeekingStore } from '@/sidebar/sidebar';

const narrow = '@container (width < 20rem)';

const styles = stylex.create({
	zones: {
		pointerEvents: 'none',
		position: 'absolute',
		inset: spacingVars['--spacing-4'],
		zIndex: 50,
		display: 'flex',
		gap: spacingVars['--spacing-2'],
		containerType: 'inline-size',
	},
	// Past the peeking sidebar's overhang. The collapsed rail already takes up space in the layout.
	pastPeekingSidebar: {
		left: `calc(${spacingVars['--spacing-4']} + var(--sidebar-width) - var(--sidebar-width-icon))`,
	},
	side: {
		display: { default: 'flex', '@container (width < 3rem)': 'none' },
		flex: 1,
		alignItems: 'center',
		minWidth: 0,
	},
	right: { justifyContent: 'flex-end' },
	zone: {
		width: '11rem',
		minWidth: 0,
		height: 'min(20rem, 70%)',
		paddingBlock: spacingVars['--spacing-2'],
		paddingInline: { default: spacingVars['--spacing-2'], [narrow]: 0 },
		borderRadius: 16,
		borderWidth: 1,
		borderStyle: 'solid',
		borderColor: colorVars['--color-border'],
		backgroundColor: colorVars['--color-background-popover'],
		boxShadow: shadowVars['--shadow-high'],
	},
	disabled: { opacity: effects.dimmedOpacity },
	target: {
		display: 'flex',
		flexDirection: 'column',
		alignItems: 'center',
		justifyContent: 'center',
		gap: spacingVars['--spacing-2'],
		width: '100%',
		height: '100%',
		paddingInline: { default: spacingVars['--spacing-3'], [narrow]: 0 },
		borderRadius: radiusVars['--radius-container'],
		borderWidth: 2,
		borderStyle: 'dashed',
		borderColor: colorVars['--color-border'],
		textAlign: 'center',
		overflowWrap: { default: null, [narrow]: 'anywhere' },
		fontSize: typeScaleVars['--text-label-size'],
		lineHeight: typeScaleVars['--text-label-leading'],
		fontWeight: fontWeightVars['--font-weight-medium'],
		color: colorVars['--color-text-secondary'],
		transition: `color ${durationVars['--duration-fast']} ${easeVars['--ease-standard']}, background-color ${durationVars['--duration-fast']} ${easeVars['--ease-standard']}, border-color ${durationVars['--duration-fast']} ${easeVars['--ease-standard']}`,
	},
	over: {
		borderColor: colorVars['--color-accent'],
		backgroundColor: `color-mix(in srgb, ${colorVars['--color-accent']} 10%, transparent)`,
		color: colorVars['--color-text-accent'],
	},
});

/** Dragging another dashboard over the open one shows zones to add it as a left or right split */
export function DashboardSplitZones({ dashboard }: { dashboard: Dashboard }) {
	const { source } = useDragOperation();
	const draggedId = isDashboardDrag(source) ? source.data.dashboardId : undefined;
	// Locked dashboards can't be combined, whether dragged or open
	const dragged = useDashboards().find(({ id }) => id === draggedId && id !== dashboard.id);
	const combinable = dragged !== undefined && dashboard.locked !== true && dragged.locked !== true;
	const sidebarCollapsed = useSelector(sidebarCollapsedStore);
	const sidebarPeeking = useSelector(sidebarPeekingStore) && sidebarCollapsed;
	const transition = useMotionTransition({ duration: duration.fast, ease: easing.entrance });
	const exitTransition = useMotionTransition({ duration: duration.exit, ease: easing.exit });

	const disabled = dragged !== undefined && !canJoinLayouts([dashboard.layout, dragged.layout]);

	return (
		<div {...stylex.props(styles.zones, sidebarPeeking && styles.pastPeekingSidebar)}>
			<LazyMotion features={domAnimation} strict>
				<AnimatePresence>
					{combinable &&
						(['left', 'right'] as const).map((side) => (
							<m.div
								key={side}
								{...stylex.props(styles.side, side === 'right' && styles.right)}
								initial={{ opacity: 0, x: side === 'left' ? -16 : 16 }}
								animate={{ opacity: 1, x: 0 }}
								exit={{ opacity: 0, x: side === 'left' ? -16 : 16, transition: exitTransition }}
								transition={transition}
							>
								<SplitZone dashboardId={dashboard.id} side={side} disabled={disabled} />
							</m.div>
						))}
				</AnimatePresence>
			</LazyMotion>
		</div>
	);
}

function SplitZone({
	dashboardId,
	side,
	disabled,
}: {
	dashboardId: string;
	side: SplitZoneData['side'];
	disabled: boolean;
}) {
	const { ref, isDropTarget } = useDroppable<SplitZoneData>({
		id: `split-zone-${side}`,
		accept: dashboardDragType,
		data: { kind: 'split-zone', dashboardId, side },
		disabled,
		// The dragged row can overlap a zone while the pointer is still reordering dashboards in the sidebar.
		collisionDetector: pointerIntersection,
		// dnd-kit's `CollisionPriority.Highest`, above the sidebar's dashboards
		collisionPriority: 4,
	});
	const PanelIcon = side === 'left' ? PanelLeftIcon : PanelRightIcon;

	return (
		<div ref={ref} {...stylex.props(styles.zone, disabled && styles.disabled)}>
			<div {...stylex.props(styles.target, isDropTarget && styles.over)}>
				<Icon icon={PanelIcon} size="md" />
				{disabled ? 'Too many side by side panes' : side === 'left' ? 'Add left split' : 'Add right split'}
			</div>
		</div>
	);
}

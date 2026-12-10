import { colorVars, radiusVars, sizeVars, spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import FolderIcon from 'lucide-react/icons/folder';
import LayoutDashboardIcon from 'lucide-react/icons/layout-dashboard';
import UserIcon from 'lucide-react/icons/user';
import UsersIcon from 'lucide-react/icons/users';
import { m, useIsPresent } from 'motion/react';
import type { Ref } from 'react';
import type { DraggedKind } from '@/sidebar/drag';
import { type RowBox, SidebarMenuItem } from '@/sidebar/sidebar-ui';

const MotionSidebarMenuItem = m.create(SidebarMenuItem);

const styles = stylex.create({
	removed: {
		display: 'none',
	},
	// Matches the dashboards' buttons, see `sidebar-ui.css` for the rail
	placeholder: {
		display: 'flex',
		alignItems: 'center',
		gap: spacingVars['--spacing-2'],
		height: sizeVars['--size-element-md'],
		overflow: 'hidden',
		paddingInline: spacingVars['--spacing-2'],
		borderWidth: 1,
		borderStyle: 'dashed',
		borderColor: colorVars['--color-border-emphasized'],
		borderRadius: radiusVars['--radius-element'],
		color: colorVars['--color-text-secondary'],
		fontSize: typeScaleVars['--text-label-size'],
		whiteSpace: 'nowrap',
	},
	active: {
		borderColor: colorVars['--color-accent'],
		backgroundColor: `color-mix(in srgb, ${colorVars['--color-accent']} 10%, transparent)`,
		color: colorVars['--color-text-accent'],
	},
});

function content(dragged: DraggedKind, shared: boolean, crossing: boolean) {
	if (dragged === 'pane') {
		return { Icon: LayoutDashboardIcon, label: shared ? 'Move to new shared dashboard' : 'Move to new dashboard' };
	}
	const noun = dragged === 'folder' ? 'folder' : 'dashboard';
	if (!crossing) {
		return { Icon: dragged === 'folder' ? FolderIcon : LayoutDashboardIcon, label: `Move ${noun}` };
	}
	return shared ? { Icon: UsersIcon, label: `Share ${noun}` } : { Icon: UserIcon, label: `Stop sharing ${noun}` };
}

export function DropPlaceholder({
	ref,
	dragged,
	shared,
	crossing,
	depth = 0,
	box,
	active,
}: {
	ref?: Ref<HTMLLIElement>;
	dragged: DraggedKind;
	shared: boolean;
	/** What's dragged comes from the other section */
	crossing: boolean;
	/** How deep in folders it'd go */
	depth?: number;
	box?: RowBox;
	active: boolean;
}) {
	const { Icon, label } = content(dragged, shared, crossing);
	const isPresent = useIsPresent();
	return (
		// A motion component so the dashboards' `AnimatePresence` removes it right away instead of waiting for an exit animation.
		// Hidden while it's removed, so a dashboard dropped in its spot doesn't push the ones below down for a frame.
		<MotionSidebarMenuItem
			ref={ref}
			depth={depth}
			box={box}
			xstyle={active && !isPresent && styles.removed}
			// The hint in the empty Shared section fades with its heading instead, which runs its children's exits
			exit={active ? { opacity: 0 } : undefined}
			transition={{ duration: 0 }}
		>
			<div data-sidebar="drop-placeholder" {...stylex.props(styles.placeholder, active && styles.active)}>
				<Icon />
				<span>{label}</span>
			</div>
		</MotionSidebarMenuItem>
	);
}

import { navItemStyles } from '@astryxdesign/core/NavItem/navItemStyles.stylex';
import { colorVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import { focusOutlineProps } from '@astryxdesign/core/utils/focusOutline.stylex';
import { interactionOverlayStyles } from '@astryxdesign/core/utils/interactionOverlay.stylex';
import * as stylex from '@stylexjs/stylex';
import { useRouter } from '@tanstack/react-router';
import { type ComponentProps, type HTMLAttributes, type ReactNode, useRef } from 'react';
import { RouterLink } from '@/components/router-link';
import { useSidebar } from '@/sidebar/sidebar-context';
import './sidebar-ui.css';

// Styled like Astryx's `SideNavItem`, since `SideNav` can't peek over the panes or animate in the steps this sidebar does

const styles = stylex.create({
	section: {
		display: 'flex',
		flexDirection: 'column',
		gap: spacingVars['--spacing-2'],
		padding: spacingVars['--spacing-2'],
	},
	content: {
		display: 'flex',
		flex: 1,
		flexDirection: 'column',
		gap: spacingVars['--spacing-2'],
		minHeight: 0,
		overflowY: 'auto',
		overscrollBehavior: 'contain',
	},
	group: {
		position: 'relative',
		display: 'flex',
		flexDirection: 'column',
		width: '100%',
		minWidth: 0,
		padding: spacingVars['--spacing-2'],
	},
	menu: {
		display: 'flex',
		flexDirection: 'column',
		gap: spacingVars['--spacing-1'],
		width: '100%',
		minWidth: 0,
		margin: 0,
		padding: 0,
		listStyle: 'none',
	},
	item: {
		position: 'relative',
	},
	button: {
		overflow: 'hidden',
		color: 'inherit',
		whiteSpace: 'nowrap',
	},
	// Lines its icon up with the other rows'
	sm: {
		paddingInline: spacingVars['--spacing-2'],
	},
	// Two lines, ex. the source control
	lg: {
		height: 48,
	},
	// Selected dashboards, besides the open one
	highlighted: {
		backgroundColor: colorVars['--color-neutral'],
	},
	// The open page or dashboard is accent muted, like the selected item in MD3's navigation drawer
	active: {
		backgroundColor: colorVars['--color-accent-muted'],
		color: colorVars['--color-text-primary'],
	},
});

type XStyle = { xstyle?: stylex.StyleXStyles | false };

export function SidebarHeader(props: Omit<ComponentProps<'div'>, 'className'>) {
	return <div data-sidebar="header" {...props} {...stylex.props(styles.section)} />;
}

export function SidebarFooter(props: Omit<ComponentProps<'div'>, 'className'>) {
	return <div data-sidebar="footer" {...props} {...stylex.props(styles.section)} />;
}

/** The scrolling middle of the sidebar, between its header and footer */
export function SidebarContent(props: Omit<ComponentProps<'div'>, 'className'>) {
	return <div data-sidebar="content" {...props} {...stylex.props(styles.content)} />;
}

export function SidebarGroup({ xstyle, ...props }: Omit<ComponentProps<'div'>, 'className'> & XStyle) {
	return <div data-sidebar="group" {...props} {...stylex.props(styles.group, xstyle)} />;
}

export function SidebarMenu({ xstyle, ...props }: Omit<ComponentProps<'ul'>, 'className'> & XStyle) {
	return <ul data-sidebar="menu" {...props} {...stylex.props(styles.menu, xstyle)} />;
}

export function SidebarMenuItem({ xstyle, ...props }: Omit<ComponentProps<'li'>, 'className'> & XStyle) {
	// After the styles, so motion's inline styles apply
	return <li data-sidebar="menu-item" {...stylex.props(styles.item, xstyle)} {...props} />;
}

type SidebarMenuButtonProps = Omit<HTMLAttributes<HTMLElement>, 'ref' | 'className'> &
	XStyle & {
		/** A callback, which both the button and the link take, ex. a drag handle's or a menu's */
		ref?: (element: HTMLElement | null) => void;
		/** Renders a link instead of a button */
		href?: string;
		disabled?: boolean;
		/** The open page or dashboard */
		isActive?: boolean;
		/** Selected along with others, ex. for closing several dashboards */
		isHighlighted?: boolean;
		/** `lg` fits two lines */
		size?: 'sm' | 'md' | 'lg';
		/** Shown in a tooltip while the sidebar only shows icons */
		tooltip?: ReactNode;
		/** Also shows the tooltip above the row in the expanded sidebar, ex. while the label is clipped */
		isTooltipEnabled?: boolean;
		/** Extra triggers, ex. for menus that also open from the button */
		'aria-haspopup'?: HTMLAttributes<HTMLElement>['aria-haspopup'];
	};

/** A row of the sidebar: an icon and its label, which is clipped to the icon in the rail */
export function SidebarMenuButton({
	ref,
	href,
	disabled = false,
	isActive = false,
	isHighlighted = false,
	size = 'md',
	tooltip,
	isTooltipEnabled = false,
	xstyle,
	children,
	...props
}: SidebarMenuButtonProps) {
	const { collapsed, isMobile } = useSidebar();
	const router = useRouter();
	// Whether the last press opened the link, so the click it ends with doesn't open it again
	const openedOnPress = useRef(false);
	const sx = focusOutlineProps.focusVisible(
		navItemStyles.item,
		interactionOverlayStyles.backgroundColor,
		navItemStyles[size],
		styles.button,
		size === 'sm' && styles.sm,
		size === 'lg' && styles.lg,
		isHighlighted && styles.highlighted,
		isActive && styles.active,
		disabled && navItemStyles.disabled,
		xstyle,
	);
	const shared = {
		...props,
		...sx,
		'data-sidebar': 'menu-button',
		'data-size': size,
		'data-active': isActive ? '' : undefined,
	};
	const element =
		href === undefined ? (
			<button ref={ref} type="button" disabled={disabled} {...shared}>
				{children}
			</button>
		) : (
			<RouterLink
				ref={ref}
				href={href}
				aria-current={isActive ? 'page' : undefined}
				{...shared}
				// Opens on press like a tab, so the page starts switching before the button is released. Dragging a dashboard
				// from there still reorders it. Touches open on release so they can scroll the sidebar, and modified clicks
				// keep their meaning, ex. selecting dashboards. The mobile drawer closes once the page opens, so the release
				// would land on the page below.
				onPointerDown={(event) => {
					props.onPointerDown?.(event);
					openedOnPress.current =
						event.pointerType === 'mouse' &&
						event.button === 0 &&
						!(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) &&
						!isActive &&
						!isMobile;
					if (openedOnPress.current) {
						void router.navigate({ href });
					}
				}}
				onClick={(event) => {
					props.onClick?.(event);
					// Keyboard and assistive technology clicks have no presses, and always open the link
					if (openedOnPress.current && event.detail > 0) {
						event.preventDefault();
					}
					openedOnPress.current = false;
				}}
			>
				{children}
			</RouterLink>
		);

	if (tooltip === undefined) {
		return element;
	}
	return (
		<Tooltip
			content={tooltip}
			// Over the label it completes in the expanded sidebar, clear of previews beside the row
			placement={collapsed ? 'end' : 'above'}
			alignment={collapsed ? 'center' : 'start'}
			isEnabled={(collapsed || isTooltipEnabled) && !isMobile}
		>
			{element}
		</Tooltip>
	);
}

/** Passive content at the end of a row, ex. a shortcut. Hidden in the rail. */
export function SidebarMenuBadge(props: Omit<ComponentProps<'div'>, 'className'>) {
	return <div data-sidebar="menu-badge" {...props} />;
}

/** A button at the end of a row, ex. a menu. Shown while the row is hovered or focused on devices with hover. */
export function SidebarMenuAction({ hidden = false, children }: { hidden?: boolean; children: ReactNode }) {
	return (
		<div data-sidebar="menu-action" data-hidden={hidden ? '' : undefined}>
			{children}
		</div>
	);
}

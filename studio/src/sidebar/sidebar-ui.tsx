import { ScrollableArea } from '@astryxdesign/core/ScrollableArea';
import { navItemStyles } from '@astryxdesign/core/NavItem/navItemStyles.stylex';
import { colorVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import { focusOutlineProps } from '@astryxdesign/core/utils/focusOutline.stylex';
import { interactionOverlayStyles } from '@astryxdesign/core/utils/interactionOverlay.stylex';
import { scrollFade } from '@/components/scroll-fade';
import * as stylex from '@stylexjs/stylex';
import { useRouter } from '@tanstack/react-router';
import { type ComponentProps, type HTMLAttributes, type ReactNode, useRef } from 'react';
import { RouterLink } from '@/components/router-link';
import { useSidebar } from '@/sidebar/sidebar-context';
import { seriesColor } from '@/widgets/series-color';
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
		flex: 1,
		minHeight: 0,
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
	// Rows in folders, see `sidebar-ui.css` for the rail
	indent: (depth: number) => ({
		marginInlineStart: `calc(${depth} * ${spacingVars['--spacing-3']})`,
	}),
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
export function SidebarContent({ children }: { children: ReactNode }) {
	return (
		<ScrollableArea
			data-sidebar="content"
			ref={scrollFade}
			data-scroll-fade=""
			label="Pages and dashboards"
			overscroll="contain"
			xstyle={styles.content}
		>
			{children}
		</ScrollableArea>
	);
}

export function SidebarGroup({ xstyle, ...props }: Omit<ComponentProps<'div'>, 'className'> & XStyle) {
	return <div data-sidebar="group" {...props} {...stylex.props(styles.group, xstyle)} />;
}

export function SidebarMenu({ xstyle, ...props }: Omit<ComponentProps<'ul'>, 'className'> & XStyle) {
	return <ul data-sidebar="menu" {...props} {...stylex.props(styles.menu, xstyle)} />;
}

/** A row's part of a box drawn around an expanded folder */
export type BoxPart = { edge: 'start' | 'middle' | 'end' | 'start end'; color: number | undefined };

/** A colored folder's box, a chart series color mixed into the hover tint */
function boxFill(part: BoxPart | undefined): string | undefined {
	return part?.color === undefined
		? undefined
		: `color-mix(in srgb, ${seriesColor(part.color)} 15%, var(--color-overlay-hover))`;
}
/** The boxes a row is in: its top-level folder's, and a nested folder's while it's hovered or dropped into */
export type RowBox = {
	top: BoxPart | undefined;
	nested: BoxPart | undefined;
	/** The color of the nearest colored folder around the row, which its selection takes instead of the accent */
	accent?: number | undefined;
};

/** `depth` indents rows in folders, `box` draws the boxes around expanded folders (see `sidebar-ui.css`) */
export function SidebarMenuItem({
	xstyle,
	depth = 0,
	folding,
	box,
	...props
}: Omit<ComponentProps<'li'>, 'className'> & XStyle & { depth?: number; box?: RowBox; folding?: number | undefined }) {
	const { style, ...rest } = props;
	const sx = stylex.props(styles.item, depth > 0 && styles.indent(depth), xstyle);
	const boxStyles = box && {
		'--fold-index': folding,
		'--box-fill': boxFill(box.top),
		'--nested-box-fill': boxFill(box.nested),
		'--folder-color': box.accent === undefined ? undefined : seriesColor(box.accent),
	};
	// Motion's inline styles apply after the indent's
	return (
		<li
			data-sidebar="menu-item"
			data-depth={depth > 0 ? depth : undefined}
			data-folding={folding}
			data-box={box?.top?.edge}
			data-nested-box={box?.nested?.edge}
			data-folder-color={box?.accent === undefined ? undefined : ''}
			{...sx}
			style={{ ...sx.style, ...boxStyles, ...style }}
			{...rest}
		/>
	);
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
		/** Whether hovering and pressing fill the row. Folders' don't, like a browser's tab groups, see `sidebar-ui.css`. */
		hasHoverFill?: boolean;
		/** `lg` fits two lines */
		size?: 'sm' | 'md' | 'lg';
		/** Shown in a tooltip while the sidebar only shows icons */
		tooltip?: ReactNode;
		/** Also shows the tooltip above the row in the expanded sidebar, ex. while the label is clipped */
		isTooltipEnabled?: boolean;
		tooltipHover?: Pick<ComponentProps<typeof Tooltip>, 'delay' | 'onOpenChange' | 'isOpen'>;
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
	hasHoverFill = true,
	size = 'md',
	tooltip,
	isTooltipEnabled = false,
	tooltipHover,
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
		hasHoverFill && interactionOverlayStyles.backgroundColor,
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
			isEnabled={!isMobile}
			// Close an already open rail tooltip once peeking reveals the full label.
			isOpen={collapsed || isTooltipEnabled ? undefined : false}
			{...tooltipHover}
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

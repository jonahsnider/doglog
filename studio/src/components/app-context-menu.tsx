// oxlint-disable max-lines -- Context menus and their ellipsis buttons share how their entries are shown
import { ContextMenu } from '@astryxdesign/core/ContextMenu';
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuDivider,
	DropdownMenuItem,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSubMenu,
} from '@astryxdesign/core/DropdownMenu';
import { IconButton } from '@astryxdesign/core/IconButton';
import { colorVars, focusVars, radiusVars, spacingVars, sizeVars } from '@astryxdesign/core/theme/tokens.stylex';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import * as stylex from '@stylexjs/stylex';
import type { StyleXStyles } from '@stylexjs/stylex';
import type { HotkeyChord } from '@tanstack/react-hotkeys';
import EllipsisIcon from 'lucide-react/icons/ellipsis';
import { type ComponentProps, type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import { useEventListener } from 'usehooks-ts';
import { Shortcut } from '@/components/shortcut';
import { TooltipLabel } from '@/components/tooltip-label';
import { useMobileLayout } from '@/lib/mobile-layout';
import { showMenuNatively } from '@/ios/native-menu';
import { anchorOf } from '@/ios/native-ui';
import { useLongPress } from '@astryxdesign/core/hooks';

export type MenuAction = {
	label: string;
	/** Identifies the item when labels can repeat, ex. folders with the same name */
	id?: string;
	shortcut?: HotkeyChord;
	/** A single key that selects the item while its menu is open, ex. `S` */
	accessKey?: string;
	disabled?: boolean;
	description?: string;
	/** Shown in red, for actions that remove something */
	destructive?: boolean;
	onSelect: () => void;
};

/** Toggling it keeps the menu open, unless it's one of several choices that `closeOnClick` */
export type MenuCheckbox = {
	label: string;
	checked: boolean;
	closeOnClick?: boolean;
	onCheckedChange: (checked: boolean) => void;
};

/** A row of colors like a browser's tab group colors, after none. `picked` is the picked color's index. */
type MenuColors = {
	label: string;
	colors: readonly { label: string; color: string }[];
	picked: number | undefined;
	onPick: (color: number | undefined) => void;
};

type Submenu = {
	label: string;
	/** Identifies the submenu when labels can repeat */
	id?: string;
	disabled?: boolean;
} & (
	| { items: readonly MenuEntry[] }
	| {
			choices: readonly { value: string; label: string; icon?: ReactNode }[];
			value: string | null;
			onValueChange: (value: string) => void;
	  }
);

export type MenuEntry = MenuAction | MenuCheckbox | MenuColors | Submenu | 'separator';
export type MenuPoint = Readonly<Pick<MouseEvent, 'clientX' | 'clientY'>>;

/**
 * Selects a menu's items by their access keys, while it's open. Selecting clicks the item, so the menu closes
 * like it does for any other pick.
 */
function AccessKeys({ elements }: { elements: Map<string, HTMLElement> }) {
	// Capture so the menu's typeahead and the app's shortcuts don't also handle the key.
	useEventListener(
		'keydown',
		(event) => {
			if (
				event.defaultPrevented ||
				event.repeat ||
				event.isComposing ||
				event.metaKey ||
				event.ctrlKey ||
				event.altKey
			) {
				return;
			}
			if (!(event.target instanceof Element)) {
				return;
			}
			const target = event.target;
			// An open flyout can leave focus on its trigger until the user moves into it.
			const flyout = target.closest('[role="menuitem"][aria-expanded="true"]')?.getAttribute('aria-controls');
			const menuId = flyout ?? target.closest('[role="menu"]')?.id;
			const element = elements.get(event.key.toLowerCase());
			if (menuId !== undefined && element?.closest('[role="menu"]')?.id === menuId) {
				event.preventDefault();
				event.stopPropagation();
				element.click();
			}
		},
		undefined,
		true,
	);

	return null;
}

export function MenuEntries({ items }: { items: readonly MenuEntry[] }) {
	const [elements] = useState(() => new Map<string, HTMLElement>());
	return (
		<>
			{items.some((item) => typeof item === 'object' && 'accessKey' in item) && <AccessKeys elements={elements} />}
			<MenuItems items={items} elements={elements} />
		</>
	);
}

function MenuItems({ items, elements }: { items: readonly MenuEntry[]; elements: Map<string, HTMLElement> }) {
	const mobile = useMobileLayout();
	return items.map((item, index, all) => {
		if (item === 'separator') {
			const previous = all[index - 1];
			return <DropdownMenuDivider key={`after ${typeof previous === 'object' ? previous.label : ''}`} />;
		}

		if ('items' in item || 'choices' in item) {
			return (
				<DropdownMenuSubMenu key={item.id ?? item.label} label={item.label} isDisabled={item.disabled ?? false}>
					{'choices' in item ? (
						<DropdownMenuRadioGroup label={item.label} value={item.value ?? undefined} onChange={item.onValueChange}>
							{item.choices.map(({ value, label, icon }) => (
								<DropdownMenuRadioItem key={value} value={value} label={label} icon={icon} />
							))}
						</DropdownMenuRadioGroup>
					) : (
						<MenuEntries items={item.items} />
					)}
				</DropdownMenuSubMenu>
			);
		}

		if ('colors' in item) {
			return <ColorRow key={item.label} {...item} />;
		}

		if ('checked' in item) {
			return (
				<DropdownMenuCheckboxItem
					key={item.label}
					label={item.label}
					value={item.checked}
					hasCloseOnSelect={item.closeOnClick ?? false}
					onChange={item.onCheckedChange}
				/>
			);
		}

		const accessKey = item.accessKey?.toLowerCase();
		const shortcut = item.shortcut ?? (item.accessKey === undefined ? undefined : { key: item.accessKey });
		return (
			<DropdownMenuItem
				key={item.id ?? item.label}
				ref={
					accessKey === undefined || item.disabled === true
						? undefined
						: (element: HTMLElement | null) => {
								if (element) {
									elements.set(accessKey, element);
								} else {
									elements.delete(accessKey);
								}
							}
				}
				label={item.label}
				aria-keyshortcuts={item.accessKey}
				description={item.description}
				isDisabled={item.disabled ?? false}
				variant={item.destructive === true ? 'destructive' : undefined}
				endContent={
					mobile || shortcut === undefined ? undefined : (
						<span aria-hidden={item.accessKey !== undefined || undefined}>
							<Shortcut hotkey={shortcut} />
						</span>
					)
				}
				onClick={item.onSelect}
			/>
		);
	});
}

const styles = stylex.create({
	colors: {
		display: 'flex',
		gap: spacingVars['--spacing-1'],
		paddingBlock: spacingVars['--spacing-1'],
		paddingInline: spacingVars['--spacing-2'],
	},
	color: {
		display: 'flex',
		alignItems: 'center',
		justifyContent: 'center',
		width: sizeVars['--size-element-sm'],
		height: sizeVars['--size-element-sm'],
		padding: 0,
		borderStyle: 'none',
		borderRadius: radiusVars['--radius-full'],
		backgroundColor: { default: 'transparent', ':hover': colorVars['--color-overlay-hover'] },
		outlineStyle: { default: 'none', ':focus-visible': focusVars['--focus-outline-style'] },
		outlineWidth: focusVars['--focus-outline-width'],
		outlineColor: focusVars['--focus-outline-color'],
		boxShadow: {
			default: null,
			':is([aria-checked=true])': `inset 0 0 0 2px ${colorVars['--color-text-primary']}`,
		},
		cursor: 'pointer',
	},
	fill: (color: string) => ({
		width: spacingVars['--spacing-4'],
		height: spacingVars['--spacing-4'],
		borderRadius: radiusVars['--radius-full'],
		backgroundColor: color,
	}),
});

/** Left and Right move along a row of colors, which the menu's Up and Down also move through */
function moveAlongRow(event: React.KeyboardEvent<HTMLElement>) {
	if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
		return;
	}
	const forward = (event.key === 'ArrowRight') !== event.currentTarget.matches(':dir(rtl)');
	const sibling = forward ? event.currentTarget.nextElementSibling : event.currentTarget.previousElementSibling;
	if (sibling instanceof HTMLElement) {
		event.preventDefault();
		event.stopPropagation();
		sibling.focus();
	}
}

function ColorRow({ label, colors, picked, onPick }: MenuColors) {
	const choices = [
		{ label: 'No color', color: 'var(--color-neutral)', index: undefined },
		...colors.map((choice, index) => ({ ...choice, index })),
	];
	return (
		<div role="group" aria-label={label} {...stylex.props(styles.colors)}>
			{choices.map((choice) => (
				<button
					key={choice.label}
					type="button"
					role="menuitemradio"
					aria-label={choice.label}
					aria-checked={choice.index === picked}
					tabIndex={-1}
					{...stylex.props(styles.color)}
					onKeyDown={moveAlongRow}
					// Stays open, so other colors can be tried
					onClick={() => onPick(choice.index)}
				>
					<span {...stylex.props(styles.fill(choice.color))} />
				</button>
			))}
		</div>
	);
}

/** Where the menu was opened with a pointer, `undefined` when it was opened from the keyboard */
function menuPoint(event: React.MouseEvent | React.TouchEvent): MenuPoint | undefined {
	if ('touches' in event) {
		return event.touches[0];
	}
	return event.button === 2 || event.ctrlKey ? { clientX: event.clientX, clientY: event.clientY } : undefined;
}

/** Whether the right-click being pressed shows the browser's menu instead of one of these, from when one first opens */
let showsBrowserMenu: boolean | undefined;

/**
 * Lets a right-click on an open menu, or on what it was opened from, close the menu and show the browser's instead.
 * It's decided as the button is pressed, since a press outside the menu closes it before the menu event is sent. The
 * menu event is stopped before it reaches React, so no handler prevents it, including ones that send their own, ex. 3D
 * views.
 */
function allowBrowserMenu() {
	if (showsBrowserMenu !== undefined) {
		return;
	}
	showsBrowserMenu = false;
	window.addEventListener(
		'pointerdown',
		(event) => {
			showsBrowserMenu = false;
			if (event.button !== 2 || !(event.target instanceof Element)) {
				return;
			}

			let menu = event.target.closest('[role="menu"]');
			// Submenus are inside the menu they're opened from
			while (menu?.parentElement?.closest('[role="menu"]')) {
				menu = menu.parentElement.closest('[role="menu"]');
			}
			if (menu) {
				showsBrowserMenu = true;
				menu.closest<HTMLElement>('[popover]')?.hidePopover();
			} else {
				showsBrowserMenu = event.target.closest('[data-context-menu]')?.matches('[data-menu-open]') ?? false;
			}
		},
		true,
	);
	window.addEventListener(
		'keydown',
		() => {
			showsBrowserMenu = false;
		},
		true,
	);
	window.addEventListener(
		'contextmenu',
		(event) => {
			if (showsBrowserMenu === true) {
				event.stopImmediatePropagation();
			}
		},
		true,
	);
}

type ContextMenuProps = {
	/** Or a function of the right-clicked element, for menus that depend on what's under the pointer */
	items: readonly MenuEntry[] | ((target: Element, point?: MenuPoint) => readonly MenuEntry[]);
	children: ReactNode;
	label?: string;
	/** Shows the browser's own context menu instead */
	disabled?: boolean;
	/** Wraps `children` in a `span`, for inline content */
	inline?: boolean;
	triggerXstyle?: StyleXStyles | StyleXStyles[];
	onOpenChange?: (open: boolean) => void;
};

/** The web's context menu, see `AppContextMenu` */
function WebContextMenu({
	items,
	children,
	label = 'Context menu',
	disabled = false,
	inline = false,
	triggerXstyle,
	onOpenChange,
}: ContextMenuProps) {
	const [origin, setOrigin] = useState<{ target: Element; point: MenuPoint | undefined }>();
	const [open, setOpen] = useState(false);
	const remember = (event: React.MouseEvent | React.TouchEvent) => {
		if (typeof items === 'function' && event.target instanceof Element) {
			setOrigin({ target: event.target, point: menuPoint(event) });
		}
	};

	let entries: readonly MenuEntry[] = [];
	if (typeof items !== 'function') {
		entries = items;
	} else if (origin) {
		entries = items(origin.target, origin.point);
	}

	return (
		<ContextMenu
			label={label}
			isDisabled={disabled}
			triggerAs={inline ? 'span' : 'div'}
			triggerXstyle={triggerXstyle}
			data-context-menu=""
			data-menu-open={open ? '' : undefined}
			onContextMenu={remember}
			onTouchStart={remember}
			onOpenChange={(next) => {
				if (next) {
					allowBrowserMenu();
				}
				setOpen(next);
				onOpenChange?.(next);
			}}
			menuContent={open && <MenuEntries items={entries} />}
		>
			{children}
		</ContextMenu>
	);
}

type ActionMenuProps = {
	items: (trigger: Element) => readonly MenuEntry[];
	/** Shown in the button's tooltip */
	label: string;
	/** The button's name, when it needs to say more than its tooltip, ex. which row it's for */
	accessibleLabel?: string;
	triggerXstyle?: StyleXStyles;
	/** Leaves the button out of the tab order, ex. in a tree that's a single tab stop */
	isFocusable?: boolean;
	/** Where focus goes when the menu closes instead of the button while it isn't focusable, ex. its row */
	finalFocus?: RefObject<HTMLElement | null>;
	/**
	 * Shows a plain button until this turns off or the button is pressed, since the menu and its tooltip take a while
	 * to mount, ex. in every row of a list. Turn it off before the button can be hovered or focused, ex. once its row is,
	 * so the real one is there by then.
	 */
	deferred?: boolean;
	onOpenChange?: (open: boolean) => void;
} & Pick<ComponentProps<typeof DropdownMenu>, 'header' | 'menuWidth'>;

/** The web's ellipsis button menu, see `AppActionMenu` */
function WebActionMenu({
	items,
	label,
	accessibleLabel = label,
	triggerXstyle,
	isFocusable = true,
	finalFocus,
	deferred = false,
	onOpenChange,
	...menu
}: ActionMenuProps) {
	const trigger = useRef<HTMLElement>(null);
	/** The button, while the menu is open */
	const [openFrom, setOpenFrom] = useState<HTMLElement>();
	// Pressed while deferred, ex. from a screen reader's virtual cursor, which doesn't hover or focus it first
	const [pressed, setPressed] = useState(false);
	useEffect(() => {
		if (!pressed) {
			return undefined;
		}
		// Opens it like any other press, which moves focus into the menu when no pointer pressed it. Once the menu has
		// set up, which it doesn't finish in its first commit.
		const frame = requestAnimationFrame(() => trigger.current?.click());
		return () => cancelAnimationFrame(frame);
	}, [pressed]);

	if (deferred && !pressed) {
		return (
			<IconButton
				label={accessibleLabel}
				icon={<EllipsisIcon />}
				variant="ghost"
				size="sm"
				xstyle={triggerXstyle}
				tabIndex={isFocusable ? undefined : -1}
				aria-haspopup="menu"
				aria-expanded={false}
				onPointerDown={(event) => event.stopPropagation()}
				onClick={(event) => {
					event.stopPropagation();
					setPressed(true);
				}}
				onDoubleClick={(event) => event.stopPropagation()}
			/>
		);
	}

	return (
		<DropdownMenu
			{...menu}
			alignment="end"
			onOpenChange={(next) => {
				setOpenFrom(next ? (trigger.current ?? undefined) : undefined);
				onOpenChange?.(next);
				if (!next && finalFocus && !isFocusable) {
					// After the menu returns focus to the button
					requestAnimationFrame(() => {
						if (document.activeElement === trigger.current) {
							finalFocus.current?.focus();
						}
					});
				}
			}}
			renderTrigger={(props) => (
				<Tooltip content={<TooltipLabel label={label} />} isEnabled={openFrom === undefined}>
					<IconButton
						{...props}
						ref={(element: HTMLElement | null) => {
							props.ref(element);
							trigger.current = element;
						}}
						label={accessibleLabel}
						icon={<EllipsisIcon />}
						variant="ghost"
						size="sm"
						xstyle={triggerXstyle}
						tabIndex={isFocusable ? undefined : -1}
						// Inside rows that do something else when pressed, ex. entries that are dragged and added on double-click
						onPointerDown={(event) => {
							props.onPointerDown(event);
							event.stopPropagation();
						}}
						onClick={(event) => {
							props.onClick(event);
							event.stopPropagation();
						}}
						onDoubleClick={(event) => event.stopPropagation()}
					/>
				</Tooltip>
			)}
		>
			{openFrom && <MenuEntries items={items(openFrom)} />}
		</DropdownMenu>
	);
}

const nativeStyles = stylex.create({
	trigger: { position: 'relative', WebkitTouchCallout: 'none' },
});

/**
 * The iOS app's context menu, an iOS menu from a long press or a right-click. Its trigger has `data-menu-open` while
 * it's open, like the web one.
 */
function NativeContextMenu({
	items,
	children,
	label = 'Context menu',
	disabled = false,
	inline = false,
	triggerXstyle,
	onOpenChange,
}: ContextMenuProps) {
	const [open, setOpen] = useState(false);
	const trigger = useRef<HTMLElement>(null);
	const pressed = useRef<Element>(null);
	const show = (target: Element, point: MenuPoint) => {
		const entries = typeof items === 'function' ? items(target, point) : items;
		if (open || entries.length === 0) {
			return;
		}
		setOpen(true);
		onOpenChange?.(true);
		void showMenuNatively(entries, {
			x: point.clientX,
			y: point.clientY,
			width: 1,
			height: 1,
		}).finally(() => {
			setOpen(false);
			onOpenChange?.(false);
		});
	};
	const longPress = useLongPress({
		disabled,
		onLongPress: ({ x, y }) => show(pressed.current ?? trigger.current!, { clientX: x, clientY: y }),
	});
	const Trigger = inline ? 'span' : 'div';
	return (
		<Trigger
			ref={(element: HTMLElement | null) => {
				trigger.current = element;
			}}
			aria-label={label}
			data-context-menu=""
			data-menu-open={open ? '' : undefined}
			{...stylex.props(nativeStyles.trigger, triggerXstyle)}
			{...longPress}
			onTouchStart={(event) => {
				pressed.current = event.target instanceof Element ? event.target : null;
				longPress.onTouchStart(event);
			}}
			// A pointer's right-click on iPad
			onContextMenu={(event) => {
				if (disabled) {
					return;
				}
				event.preventDefault();
				if (event.target instanceof Element) {
					show(event.target, event);
				}
			}}
		>
			{children}
		</Trigger>
	);
}

/** The iOS app's ellipsis button, which shows an iOS menu */
function NativeActionMenu({
	items,
	label,
	accessibleLabel = label,
	triggerXstyle,
	isFocusable = true,
	onOpenChange,
}: ActionMenuProps) {
	const [open, setOpen] = useState(false);
	return (
		<IconButton
			label={accessibleLabel}
			icon={<EllipsisIcon />}
			variant="ghost"
			size="sm"
			xstyle={triggerXstyle}
			tabIndex={isFocusable ? undefined : -1}
			aria-haspopup="menu"
			aria-expanded={open}
			onPointerDown={(event) => event.stopPropagation()}
			onDoubleClick={(event) => event.stopPropagation()}
			onClick={(event) => {
				event.stopPropagation();
				const button = event.currentTarget;
				setOpen(true);
				onOpenChange?.(true);
				void showMenuNatively(items(button), anchorOf(button)).finally(() => {
					setOpen(false);
					onOpenChange?.(false);
				});
			}}
		/>
	);
}

/**
 * A right-click (or long-press) menu for `children`, which are wrapped in an element that has `data-menu-open` while
 * it's open. `triggerXstyle` lays out that element, ex. filling the parent. Right-clicking it again while it's open
 * shows the browser's menu. The iOS app shows an iOS menu instead.
 */
export const AppContextMenu = STUDIO_IOS ? NativeContextMenu : WebContextMenu;

/**
 * The same actions as a context menu, from an ellipsis button. `triggerXstyle` styles the button, which has
 * `aria-expanded` while the menu is open. The iOS app shows an iOS menu instead.
 */
export const AppActionMenu = STUDIO_IOS ? NativeActionMenu : WebActionMenu;

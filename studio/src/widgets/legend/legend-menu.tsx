import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { colorVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { type ReactNode, useRef } from 'react';

import { legendButton } from './legend-button.stylex';

const styles = stylex.create({
	// Keep the gap inside the shrinking label so an icon-only trigger stays centered.
	button: { gap: 0 },
	text: { marginInlineEnd: spacingVars['--spacing-0-5'] },
	active: {
		color: colorVars['--color-text-primary'],
	},
	// Shrinks once the row's name is as short as it gets, see `LegendName`
	// Barely shrinks before then, since even a fraction of a pixel cuts its text off
	shrinkable: { flexShrink: 0.001 },
});

/**
 * A menu opened from text in a legend row, ex. a binding's role. Picking with a pointer leaves nothing focused, so
 * shortcuts like Space to play go to the timeline instead of reopening the menu.
 */
export function LegendMenu({
	label,
	trigger,
	hasChevron = true,
	isActive = false,
	isDisabled = false,
	isShrinkable = false,
	onOpenChange,
	children,
}: {
	/** The trigger's accessible name */
	label: string;
	trigger: ReactNode;
	hasChevron?: boolean;
	/** Shows the trigger in the primary text color, ex. while following */
	isActive?: boolean;
	isDisabled?: boolean;
	/** Lets the trigger shrink in a narrow legend */
	isShrinkable?: boolean;
	onOpenChange?: (open: boolean) => void;
	children: ReactNode;
}) {
	const button = useRef<HTMLButtonElement>(null);
	return (
		<DropdownMenu
			alignment="end"
			onOpenChange={(open) => {
				onOpenChange?.(open);
				if (!open) {
					// The menu returns focus to its trigger, which only keeps it when the menu was used with keys
					requestAnimationFrame(() => {
						const focused = button.current;
						if (focused && focused.matches(':focus:not(:focus-visible)')) {
							focused.blur();
						}
					});
				}
			}}
			hasChevron={hasChevron}
			button={{
				ref: button,
				label,
				variant: 'ghost',
				size: 'sm',
				isDisabled,
				xstyle: [legendButton.inline, styles.button, isActive && styles.active, isShrinkable && styles.shrinkable],
				children: hasChevron ? <span {...stylex.props(styles.text)}>{trigger}</span> : trigger,
			}}
		>
			{children}
		</DropdownMenu>
	);
}

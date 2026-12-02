import { useScrollableArea } from '@astryxdesign/core/hooks';
import { colorVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import type { ComponentPropsWithRef } from 'react';

const fade = spacingVars['--spacing-3'];
const surface = colorVars['--color-background-surface'];
const styles = stylex.create({
	viewport: {
		scrollPaddingBlock: fade,
		outlineOffset: { default: null, ':focus-visible': -2 },
	},
	// Paint over the rows, not the viewport, so the surface and scrollbar don't fade.
	top: {
		'::before': {
			content: '""',
			display: 'block',
			position: 'sticky',
			top: 0,
			height: fade,
			marginBottom: `calc(-1 * ${fade})`,
			backgroundImage: `linear-gradient(to bottom, ${surface}, transparent)`,
			pointerEvents: 'none',
			zIndex: 1,
		},
	},
	bottom: {
		'::after': {
			content: '""',
			display: 'block',
			position: 'sticky',
			bottom: 0,
			height: fade,
			marginTop: `calc(-1 * ${fade})`,
			backgroundImage: `linear-gradient(to top, ${surface}, transparent)`,
			pointerEvents: 'none',
			zIndex: 1,
		},
	},
});

export function LegendScrollArea({
	children,
	xstyle,
	contentStyle,
	...props
}: Pick<ComponentPropsWithRef<'div'>, 'children' | 'ref' | 'onPointerOver' | 'onPointerLeave'> & {
	xstyle: stylex.StyleXStyles;
	contentStyle: stylex.StyleXStyles;
}) {
	const scroll = useScrollableArea({
		axis: 'block',
		keyboardAccess: { owner: 'viewport', label: 'Widget legend' },
	});
	const { atStart, atEnd } = scroll.state.block;
	return (
		<div
			{...scroll.getViewportProps<HTMLDivElement>({
				...props,
				xstyle: [styles.viewport, !atStart && styles.top, !atEnd && styles.bottom, xstyle],
				onKeyDown: (event) => {
					// Let the browser scroll the focused viewport instead of seeking the timeline.
					if (event.target === event.currentTarget && (event.key === 'Home' || event.key === 'End')) {
						event.stopPropagation();
					}
				},
			})}
		>
			<div {...scroll.getContentProps<HTMLDivElement>({ xstyle: contentStyle })}>{children}</div>
		</div>
	);
}

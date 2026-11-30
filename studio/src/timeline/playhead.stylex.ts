import { colorVars, durationVars, easeVars, radiusVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';

/** The timeline's slider when its playhead can show a keyboard focus ring */
export const scrubberMarker: ReturnType<typeof stylex.defineMarker> = stylex.defineMarker();

export const playheadStyles = stylex.create({
	root: {
		position: 'absolute',
		top: '50%',
		width: 14,
		height: 14,
		borderWidth: 2,
		borderStyle: 'solid',
		borderColor: colorVars['--color-accent'],
		borderRadius: radiusVars['--radius-full'],
		backgroundColor: colorVars['--color-background-surface'],
		boxShadow: {
			default: null,
			[stylex.when.ancestor(':focus-visible', scrubberMarker)]: '0 0 0 3px var(--focus-outline-color)',
		},
		translate: '-50% var(--track-offset)',
		transitionProperty: 'translate',
		transitionDuration: `calc(${durationVars['--duration-fast']} * var(--motion-scale))`,
		transitionTimingFunction: easeVars['--ease-move'],
	},
});

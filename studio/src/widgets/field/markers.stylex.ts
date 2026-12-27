import {
	colorVars,
	durationVars,
	easeVars,
	radiusVars,
	sizeVars,
	spacingVars,
	typeScaleVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';

/** The field widget, so the controls under it can hide while it isn't hovered or focused */
export const fieldMarker: ReturnType<typeof stylex.defineMarker> = stylex.defineMarker();

export const followMarker: ReturnType<typeof stylex.defineMarker> = stylex.defineMarker();

export const toolStyles = stylex.create({
	pencil: {
		cursor:
			'url("data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2224%22 height=%2224%22 viewBox=%220 0 24 24%22%3E%3Cpath d=%22M2 22L4 15L17 2Q18 1 21 4L22 6L9 20Z%22 stroke=%22black%22 stroke-width=%221.5%22 fill=%22white%22/%3E%3Cpath d=%22M4 15L9 20M14 5L19 10M2 22L5 19%22 stroke=%22black%22 stroke-width=%221.5%22/%3E%3C/svg%3E") 2 22, crosshair',
	},
});

export const fieldControlStyles = stylex.create({
	fades: {
		transitionProperty: 'opacity',
		transitionDuration: `calc(${durationVars['--duration-fast']} * var(--motion-scale))`,
		transitionTimingFunction: easeVars['--ease-standard'],
	},
	// Hides controls over the field while it isn't hovered or focused, on devices that can hover
	hiddenWhileIdle: {
		opacity: {
			default: null,
			'@media (hover: hover)': {
				default: 0,
				[stylex.when.ancestor(':hover', fieldMarker)]: 1,
				[stylex.when.ancestor(':focus-within', fieldMarker)]: 1,
			},
		},
		transitionDuration: {
			default: `calc(${durationVars['--duration-fast']} * var(--motion-scale))`,
			'@media (hover: hover)': {
				default: `calc(${durationVars['--duration-exit']} * var(--motion-scale))`,
				[stylex.when.ancestor(':hover', fieldMarker)]: `calc(${durationVars['--duration-fast']} * var(--motion-scale))`,
				[stylex.when.ancestor(':focus-within', fieldMarker)]:
					`calc(${durationVars['--duration-fast']} * var(--motion-scale))`,
			},
		},
	},
});

export const followStyles = stylex.create({
	badge: {
		position: 'absolute',
		top: spacingVars['--spacing-1-5'],
		right: spacingVars['--spacing-1-5'],
		display: 'flex',
		maxWidth: '50%',
		alignItems: 'center',
		paddingInlineEnd: { default: null, '@media (hover: hover)': spacingVars['--spacing-1-5'] },
		paddingInlineStart: spacingVars['--spacing-1-5'],
		borderRadius: radiusVars['--radius-element'],
		backgroundColor: colorVars['--color-background-surface'],
		fontSize: typeScaleVars['--text-supporting-size'],
		lineHeight: '1rem',
	},
	stopFollowing: {
		display: 'flex',
		marginInlineStart: {
			default: spacingVars['--spacing-1'],
			'@media (hover: hover)': `calc(-1 * ${sizeVars['--size-element-sm']})`,
		},
		position: 'relative',
		backgroundColor: colorVars['--color-background-surface'],
		boxShadow: { default: null, '@media (hover: hover)': `-5px 0 5px ${colorVars['--color-background-surface']}` },
		opacity: {
			default: 1,
			'@media (hover: hover)': { default: 0, [stylex.when.ancestor(':hover', followMarker)]: 1, ':focus-within': 1 },
		},
		pointerEvents: {
			default: 'auto',
			'@media (hover: hover)': { default: 'none', [stylex.when.ancestor(':hover', followMarker)]: 'auto' },
		},
		transitionProperty: 'opacity',
		transitionDuration: `calc(${durationVars['--duration-fast']} * var(--motion-scale))`,
		transitionTimingFunction: easeVars['--ease-standard'],
	},
	label: { display: 'flex', gap: '0.25em', minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden' },
	name: { minWidth: '40%', flexShrink: 100 },
	details: { overflow: 'hidden', textOverflow: 'ellipsis' },
});

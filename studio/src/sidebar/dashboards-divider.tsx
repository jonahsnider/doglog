import {
	colorVars,
	durationVars,
	easeVars,
	radiusVars,
	spacingVars,
	typeScaleVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import { focusOutlineProps } from '@astryxdesign/core/utils/focusOutline.stylex';
import * as stylex from '@stylexjs/stylex';
import type { SyntheticEvent } from 'react';
import { useSidebar } from '@/sidebar/sidebar-context';
import { sectionLabelMarker } from './markers.stylex';

const styles = stylex.create({
	// Like the line under a browser's pinned tabs. Drawn by a pseudo-element, so the rail keeps it while hiding the rest,
	// see `sidebar-ui.css`.
	divider: {
		display: 'flex',
		alignItems: 'center',
		// Only as tall as Close all, so the line sits about as close to the rows as a browser's does to its tabs
		height: spacingVars['--spacing-4'],
		paddingInline: spacingVars['--spacing-2'],
		color: colorVars['--color-text-secondary'],
		fontSize: typeScaleVars['--text-supporting-size'],
		'::before': {
			content: '""',
			flex: 1,
			height: 1,
			backgroundColor: colorVars['--color-border'],
			transitionDuration: `calc(${durationVars['--duration-fast-max']} * var(--motion-scale))`,
			transitionProperty: 'opacity',
			transitionTimingFunction: easeVars['--ease-standard'],
		},
	},
	// Like a browser without pinned tabs, there's nothing to set apart. Fades out like the Shared heading.
	noLine: {
		'::before': {
			opacity: 0,
			transitionTimingFunction: easeVars['--ease-exit'],
		},
	},
	// On devices with hover, Close all grows out of nothing while the divider is hovered or focused, so the line reaches
	// the end until then. Pulled into the divider's padding, so its text ends with the line.
	closeAllSlot: {
		display: 'grid',
		alignSelf: 'stretch',
		marginInlineEnd: {
			default: `calc(-1 * ${spacingVars['--spacing-3']})`,
			'@media (hover: hover)': {
				default: 0,
				[stylex.when.ancestor(':hover', sectionLabelMarker)]: `calc(-1 * ${spacingVars['--spacing-3']})`,
				[stylex.when.ancestor(':focus-within', sectionLabelMarker)]: `calc(-1 * ${spacingVars['--spacing-3']})`,
			},
		},
		gridTemplateColumns: {
			default: '1fr',
			'@media (hover: hover)': {
				default: '0fr',
				[stylex.when.ancestor(':hover', sectionLabelMarker)]: '1fr',
				[stylex.when.ancestor(':focus-within', sectionLabelMarker)]: '1fr',
			},
		},
		opacity: {
			default: 1,
			'@media (hover: hover)': {
				default: 0,
				[stylex.when.ancestor(':hover', sectionLabelMarker)]: 1,
				[stylex.when.ancestor(':focus-within', sectionLabelMarker)]: 1,
			},
		},
		transitionDuration: `calc(${durationVars['--duration-fast-max']} * var(--motion-scale))`,
		transitionProperty: 'grid-template-columns, margin-inline-end, opacity',
		transitionTimingFunction: easeVars['--ease-move'],
	},
	// Clips the button while it grows, with room inside for its focus ring
	closeAllClip: {
		display: 'flex',
		alignItems: 'center',
		minWidth: 0,
		overflow: 'hidden',
	},
	closeAll: {
		marginInline: spacingVars['--spacing-1-5'],
		paddingInline: spacingVars['--spacing-1-5'],
		borderRadius: radiusVars['--radius-element'],
		lineHeight: '1rem',
		whiteSpace: 'nowrap',
	},
});

function stopPropagation(event: SyntheticEvent): void {
	event.stopPropagation();
}

/** Separates the shared dashboards from the others, ending in a button to close the others */
export function DashboardsDivider({
	line,
	onCloseAll,
}: {
	/** Whether there are shared dashboards above it to set apart, or something's dragged that could be shared */
	line: boolean;
	onCloseAll: (() => void) | undefined;
}) {
	const { isMobile } = useSidebar();
	return (
		<div data-sidebar="group-label" {...stylex.props(styles.divider, !line && styles.noLine, sectionLabelMarker)}>
			{!isMobile && onCloseAll && (
				<span {...stylex.props(styles.closeAllSlot)}>
					<span {...stylex.props(styles.closeAllClip)}>
						<button
							type="button"
							{...focusOutlineProps.focusVisible(styles.closeAll)}
							onClick={(event) => {
								event.stopPropagation();
								onCloseAll();
							}}
							onDoubleClick={stopPropagation}
						>
							Close all
						</button>
					</span>
				</span>
			)}
		</div>
	);
}

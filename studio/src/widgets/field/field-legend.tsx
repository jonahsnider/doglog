import { widgetFade } from '@/widgets/widget-fade.stylex';
import {
	colorVars,
	durationVars,
	easeVars,
	radiusVars,
	shadowVars,
	spacingVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import type { Ref, RefObject } from 'react';
import { CollapsibleLegend } from '@/widgets/legend/collapsible-legend';
import { Legend, type LegendItem } from '@/widgets/legend/legend';

const styles = stylex.create({
	// Wide when it's above the field, and tall beside it when the stage is wider than the viewed field, as wide as the room
	// beside the field at full height or a third of the stage. The aspect ratios are the viewed field's, and the 2D field
	// sets these container names on its stage.
	legend: {
		position: 'absolute',
		display: 'flex',
		flexDirection: 'column',
		top: 0,
		left: 0,
		width: 'max-content',
		maxWidth: {
			default: '100cqw',
			'@container field-landscape (min-aspect-ratio: 1.925)': 'max(33cqw, 100cqw - 100cqh * 1.925)',
			'@container field-portrait (min-aspect-ratio: 0.52)': 'max(33cqw, 100cqw - 100cqh * 0.52)',
		},
		borderEndEndRadius: radiusVars['--radius-element'],
		backgroundColor: colorVars['--color-background-surface'],
		transitionProperty: 'box-shadow',
		transitionDuration: durationVars['--duration-fast'],
		transitionTimingFunction: easeVars['--ease-standard'],
	},
	// In the widget's corner, so it pads its rows from the pane's edges too
	content: { padding: spacingVars['--spacing-2'] },
	// Above the chips along the bottom
	maxHeight: (bottomInset: number) => ({
		maxHeight: {
			default: '33cqh',
			'@container field-landscape (min-aspect-ratio: 1.925)': `calc(100cqh - ${bottomInset}px)`,
			'@container field-portrait (min-aspect-ratio: 0.52)': `calc(100cqh - ${bottomInset}px)`,
		},
	}),
	preview: { top: '1.75rem', maxHeight: '40cqh', zIndex: 1 },
	empty: { display: 'none' },
	underZoom: { boxShadow: shadowVars['--shadow-med'] },
});

/**
 * The 2D field's legend, floating over its top-left corner. Opaque so it's readable over the zoomed field, it matches
 * the pane until then, and it's shadowed while the zoomed field is under it.
 */
export function FieldLegend({
	widgetRef,
	ref,
	items,
	isUnderZoom,
	bottomInset,
}: {
	widgetRef: RefObject<HTMLDivElement>;
	ref: Ref<HTMLDivElement>;
	items: LegendItem[];
	isUnderZoom: boolean;
	bottomInset: number;
}) {
	return (
		<div
			ref={ref}
			{...stylex.props(
				styles.legend,
				styles.maxHeight(bottomInset),
				widgetFade.fadeIn,
				items.length === 0 && styles.empty,
				isUnderZoom && styles.underZoom,
			)}
		>
			<CollapsibleLegend
				overlay
				widgetRef={widgetRef}
				count={items.length}
				previewStyle={[styles.legend, styles.preview]}
				contentStyle={styles.content}
			>
				<Legend items={items} vertical />
			</CollapsibleLegend>
		</div>
	);
}

import { colorVars, spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import type { RefObject } from 'react';
import { CollapsibleLegend } from '@/widgets/legend/collapsible-legend';
import { axisWidth } from '@/widgets/graph/plot';
import { graphSection } from '@doglog/dashboards/widgets/graph/roles';
import { Legend, type LegendItem } from '@/widgets/legend/legend';
import { useLegendHighlight } from '@/widgets/legend/use-legend-highlight';
import { bindingColor } from '@/widgets/series-color';
import type { WidgetBinding } from '@/widgets/widget-type';

const styles = stylex.create({
	legends: {
		display: 'flex',
		alignItems: 'flex-start',
		columnGap: spacingVars['--spacing-6'],
		paddingInline: spacingVars['--spacing-2'],
		paddingTop: spacingVars['--spacing-2'],
		paddingBottom: spacingVars['--spacing-3'],
	},
	side: {
		minWidth: 0,
		flex: 1,
		maxWidth: 'max-content',
	},
	right: {
		marginInlineStart: 'auto',
		justifyContent: 'flex-end',
	},
	unit: {
		pointerEvents: 'none',
		position: 'absolute',
		top: spacingVars['--spacing-0-5'],
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
		paddingInline: spacingVars['--spacing-2'],
		fontSize: typeScaleVars['--text-supporting-size'],
		lineHeight: '1rem',
		color: colorVars['--color-text-secondary'],
	},
});

const rightSide = [styles.side, styles.right];

// Each axis wraps independently, but shortened names must distinguish entries across both axes.
export function GraphLegend({
	graphRef,
	plotted,
	onHighlight,
}: {
	graphRef: RefObject<HTMLDivElement>;
	plotted: readonly WidgetBinding[];
	onHighlight: (bindingId: string | undefined) => void;
}) {
	const highlight = useLegendHighlight(onHighlight);
	const names = plotted.map((binding) => binding.name);
	const items = plotted.map((binding, index): LegendItem & { right: boolean } => ({
		binding,
		color: bindingColor(binding, index),
		dimmed: binding.entry === undefined,
		right: graphSection(binding.role) === 'right',
	}));
	const left = items.filter((item) => !item.right);
	const right = items.filter((item) => item.right);
	return (
		<CollapsibleLegend widgetRef={graphRef} count={items.length} highlight={highlight} contentStyle={styles.legends}>
			{left.length > 0 && (
				<Legend items={left} dropRole="left" roles={false} distinctFrom={names} xstyle={styles.side} />
			)}
			{right.length > 0 && (
				<Legend items={right} dropRole="right" roles={false} distinctFrom={names} xstyle={rightSide} />
			)}
		</CollapsibleLegend>
	);
}

/** The unit of a y-axis, above its labels */
export function AxisUnit({
	label,
	side,
	offset = 0,
}: {
	offset?: number;
	label: string | undefined;
	side: 'left' | 'right';
}) {
	return label === undefined ? undefined : (
		<span
			{...stylex.props(styles.unit)}
			style={{ width: axisWidth, [side]: offset, textAlign: side === 'left' ? 'right' : 'left' }}
		>
			{label}
		</span>
	);
}

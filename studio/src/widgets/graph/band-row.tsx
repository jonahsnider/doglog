import { useSyncExternalStore } from 'react';
import { schedulerType } from '@doglog/dashboards/widgets/graph/roles';
import { subscribeData, type Entry } from '@/data/data-store';
import { schedulerLanes } from './command-bands';
import { RemoveEntry } from '@/widgets/legend/remove-entry';
import { colorVars, spacingVars, typeScaleVars, typographyVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { legendEntryMarker } from '../legend/markers.stylex';
import { useBindingDrag } from '@/entries/drag';
import { EntryName } from '@/entries/entry-name';
import { bandHeight, bandTop, labelHeight, laneHeight } from '@/widgets/graph/bands';
import { NoData } from '@/widgets/no-data';
import type { WidgetBinding } from '@/widgets/widget-type';

const styles = stylex.create({
	row: {
		position: 'absolute',
		fontSize: typeScaleVars['--text-supporting-size'],
		lineHeight: '1rem',
	},
	label: {
		display: 'flex',
		maxWidth: '100%',
		alignItems: 'center',
		gap: spacingVars['--spacing-1-5'],
		paddingTop: spacingVars['--spacing-0-5'],
	},
	name: {
		minWidth: 0,
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
		fontFamily: typographyVars['--font-family-code'],
		color: colorVars['--color-text-secondary'],
	},
	mechanism: {
		position: 'absolute',
		textAlign: 'right',
		color: colorVars['--color-text-secondary'],
		whiteSpace: 'nowrap',
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		right: '100%',
		paddingRight: spacingVars['--spacing-2'],
	},
	noData: {
		display: 'flex',
		alignItems: 'center',
	},
});

/** An entry's name above its bands, which are drawn on a canvas behind it */
export function BandRow({
	binding,
	top,
	height,
	insets,
}: {
	binding: WidgetBinding;
	top: number;
	height: number;
	insets: { left: number; right: number };
}) {
	const { ref, handleRef, handleProps, handleStyle, registration } = useBindingDrag(binding, { dropRole: 'bands' });
	return (
		<>
			<div
				ref={ref}
				{...stylex.props(styles.row)}
				style={{ top, height, left: insets.left, right: insets.right }}
				// Right-clicking the row offers to remove its binding, middle-clicking removes it
				data-binding-id={binding.id}
			>
				<div {...stylex.props(legendEntryMarker, styles.label)} data-graph-label>
					{/* Dragged by the name, dragging the band pans. Numbers can be moved back to an axis from the context menu. */}
					<span ref={handleRef} {...handleProps} {...stylex.props(styles.name, handleStyle)}>
						<EntryName name={binding.name} />
					</span>
					<RemoveEntry binding={binding} layout="band" />
				</div>
				{binding.entry?.type === schedulerType && <Mechanisms entry={binding.entry} width={insets.left - 8} />}
				{!binding.entry && (
					<div {...stylex.props(styles.noData)} style={{ height: bandHeight, marginTop: bandTop - labelHeight - 2 }}>
						<NoData />
					</div>
				)}
			</div>
			{registration}
		</>
	);
}

function Mechanisms({ entry, width }: { entry: Entry; width: number }) {
	const lanes = useSyncExternalStore(subscribeData, () => schedulerLanes(entry));
	return lanes.map(({ requirement, key }, index) => {
		if (index > 0 && lanes[index - 1]!.requirement === requirement) {
			return null;
		}
		const name = requirement ?? 'No requirements';
		return (
			<span
				key={key}
				{...stylex.props(styles.mechanism)}
				style={{ width, top: bandTop + laneHeight * index, lineHeight: `${bandHeight}px` }}
				title={name}
			>
				{name}
			</span>
		);
	});
}

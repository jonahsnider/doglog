import { colorVars, radiusVars, spacingVars, typographyVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useSyncExternalStore } from 'react';
import { type Entry, subscribeData } from '@/data/data-store';
import { EntryName } from '@/entries/entry-name';
import type { SeriesUnit } from '@/widgets/graph/axis-units';
import { changeAcross, formatInUnit } from '@/widgets/graph/format';
import { bindingColor } from '@/widgets/series-color';
import type { WidgetBinding } from '@/widgets/widget-type';

const styles = stylex.create({
	values: {
		display: 'grid',
		gridTemplateColumns: 'auto minmax(0, auto) auto',
		alignItems: 'center',
		columnGap: spacingVars['--spacing-2'],
		rowGap: spacingVars['--spacing-0-5'],
	},
	compare: {
		maxWidth: 'calc(100vw - 2rem)',
		gridTemplateColumns: 'auto minmax(0, auto) auto auto',
	},
	column: {
		color: colorVars['--color-text-secondary'],
		textAlign: 'end',
	},
	valueHeading: {
		gridColumnStart: 3,
	},
	row: {
		display: 'contents',
	},
	dot: {
		width: 8,
		height: 8,
		borderRadius: radiusVars['--radius-full'],
	},
	name: {
		maxWidth: '16rem',
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
		fontFamily: typographyVars['--font-family-code'],
	},
	source: {
		fontFamily: typographyVars['--font-family-body'],
		color: colorVars['--color-text-secondary'],
	},
	value: {
		// Wide enough for most values, so the tooltip rarely resizes as they change
		minWidth: '10ch',
		textAlign: 'end',
		fontFamily: typographyVars['--font-family-code'],
		fontVariantNumeric: 'tabular-nums',
	},
});

export function LineValues({
	plotted,
	time,
	baseline,
	units,
}: {
	plotted: readonly WidgetBinding[];
	time: number;
	baseline: number | undefined;
	units: ReadonlyMap<string, SeriesUnit>;
}) {
	return (
		<div {...stylex.props(styles.values, baseline !== undefined && styles.compare)}>
			{baseline !== undefined && (
				<>
					<span {...stylex.props(styles.column, styles.valueHeading)}>Value</span>
					<span {...stylex.props(styles.column)}>Δ</span>
				</>
			)}
			{plotted.flatMap((binding, index) => {
				if (binding.hidden) {
					return [];
				}
				const sources = [binding, ...binding.others];
				const numbered = import.meta.env.VITE_DOGLOG_IOS_RENDERER === '1';
				return sources.map(({ entry, source }) => (
					<div key={`${binding.id}:${source?.id}`} {...stylex.props(styles.row)}>
						<span {...stylex.props(styles.dot)} style={{ background: bindingColor(binding, index) }} />
						<span {...stylex.props(styles.name)}>
							{numbered && source?.labeled === true && (
								<span {...stylex.props(styles.source)}>{source.index + 1} </span>
							)}
							<EntryName name={binding.name} />
							{!numbered && source?.labeled === true && <span {...stylex.props(styles.source)}> {source.label}</span>}
						</span>
						<LineValue entry={entry} time={time} unit={units.get(binding.id)!} />
						{baseline !== undefined && (
							<LineChange entry={entry} start={baseline} end={time} unit={units.get(binding.id)!} />
						)}
					</div>
				));
			})}
		</div>
	);
}

function LineValue({ entry, time, unit }: { entry: Entry | undefined; time: number; unit: SeriesUnit }) {
	const value = useSyncExternalStore(subscribeData, () => entry?.samples.valueAt(time));
	return <span {...stylex.props(styles.value)}>{value === undefined ? '—' : formatInUnit(value, unit)}</span>;
}

function LineChange({
	entry,
	start,
	end,
	unit,
}: {
	entry: Entry | undefined;
	start: number;
	end: number;
	unit: SeriesUnit;
}) {
	const change = useSyncExternalStore(subscribeData, () => entry && changeAcross(entry, { start, end }, unit));
	return <span {...stylex.props(styles.value)}>{change ?? '—'}</span>;
}

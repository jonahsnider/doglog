import { Fragment } from 'react';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { ledColors } from './colors';
import { ledGrid, ledColumns } from './layout';
import { Icon } from '@astryxdesign/core/Icon';
import { colorVars, spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useDataVersion } from '@/data/data-store';
import { usePaneSidebarSwipe } from '@/panes/use-pane-sidebar-swipe';
import { useCursorTime } from '@/timeline/timeline';
import { widgetIcons } from '@/widgets/icons';
import { Legend } from '@/widgets/legend/legend';
import { LineSample } from '@/widgets/line-sample';
import { WidgetNoData } from '@/widgets/no-data';
import type { OptionControlProps, WidgetBinding, WidgetProps } from '@/widgets/widget-type';

const styles = stylex.create({
	list: {
		height: '100%',
		overflow: 'auto',
		display: 'flex',
		flexDirection: 'column',
		justifyContent: 'safe center',
		padding: spacingVars['--spacing-3'],
	},
	nextLegend: { marginTop: spacingVars['--spacing-4'] },
	row: {
		display: 'flex',
		alignItems: 'center',
		minHeight: 32,
		gap: spacingVars['--spacing-2'],
		color: colorVars['--color-text-secondary'],
		fontSize: typeScaleVars['--text-label-size'],
		marginTop: spacingVars['--spacing-1'],
	},
	grid: { flex: 1, minWidth: 0, height: '100%', minHeight: 32 },
	count: { minWidth: '9ch', textAlign: 'end' },
});

const icon = <Icon icon={widgetIcons.leds} size="sm" color="secondary" />;

// Samples change in place, so React Compiler needs the data version to read them again
function readStrip(
	{ entry, source }: Pick<WidgetBinding, 'entry' | 'source'>,
	time: number | undefined,
	_dataVersion: number,
) {
	const value = time === undefined ? undefined : entry?.samples.valueAt(time);
	if (!entry || value === undefined) {
		return { source, colors: undefined, note: 'No data', dimmed: true };
	}
	const colors = ledColors(entry.type, value);
	const invalid = entry.kind === 'string[]' ? 'Expected #RRGGBB colors' : 'Invalid LED colors';
	const note = colors === undefined ? invalid : `${colors.length} ${colors.length === 1 ? 'LED' : 'LEDs'}`;
	return { source, colors, note, dimmed: false };
}

export function LedColumns({ values, setOption }: OptionControlProps) {
	return (
		<NumberInput
			label="Columns"
			size="sm"
			width="100%"
			min={1}
			isIntegerOnly
			value={ledColumns(values)}
			onChange={(columns) => setOption('columns', String(columns))}
		/>
	);
}

function LedGrid({ colors, options }: { colors: string[]; options: WidgetProps['options'] }) {
	const { columns, rows, position } = ledGrid(colors.length, options);
	return (
		<svg {...stylex.props(styles.grid)} viewBox={`0 0 ${columns} ${rows}`}>
			{colors.map((color, index) => {
				const { x, y } = position(index);
				return (
					// oxlint-disable-next-line react/no-array-index-key -- The index identifies the physical LED
					<rect key={index} x={x + 0.05} y={y + 0.05} width={0.9} height={0.9} rx={0.08} fill={color}>
						<title>{`LED ${index}: ${color}`}</title>
					</rect>
				);
			})}
		</svg>
	);
}

export function Leds({ bindings, options }: WidgetProps) {
	const swipe = usePaneSidebarSwipe();
	const dataVersion = useDataVersion();
	const time = useCursorTime();
	const names = bindings.map((binding) => binding.name);
	return (
		<div {...swipe} data-scroll-fade="viewport" {...stylex.props(styles.list)}>
			<WidgetNoData bindings={bindings} />
			{bindings.map((binding, index) => {
				const strips = [binding, ...binding.others].map((item) => readStrip(item, time, dataVersion));
				const multiple = strips.length > 1;
				const legendNote = multiple ? undefined : strips[0]!.note;
				return (
					<Fragment key={binding.id}>
						<Legend
							items={[{ binding, icon, note: legendNote, dimmed: strips.every((strip) => strip.dimmed) }]}
							distinctFrom={names}
							xstyle={index > 0 && styles.nextLegend}
						/>
						{!binding.hidden &&
							strips.map(({ colors, source, note }) => (
								<div key={source?.id ?? binding.id} {...stylex.props(styles.row)}>
									{multiple && source && <LineSample index={source.index} />}
									{colors && colors.length > 0 && <LedGrid colors={colors} options={options} />}
									{multiple && <span {...stylex.props(styles.count)}>{note}</span>}
								</div>
							))}
					</Fragment>
				);
			})}
		</div>
	);
}

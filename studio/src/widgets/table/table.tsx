import { useVirtualizer } from '@tanstack/react-virtual'; // oxlint-disable studio/no-manual-memo -- React Compiler skips this component, because of `useVirtualizer()` and the `react-hooks/exhaustive-deps` suppression
import { colorVars, spacingVars, textSizeVars, typographyVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { shallow } from '@tanstack/store';
import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { usePreferredUnits } from '@/settings';
import { preferredTargets } from '@/preferred-units';
import { useVisibleEntries, useDataVersion, useTimeRange } from '@/data/data-store';
import { formatValue } from '@/data/format-value';
import { formatTime, seek, useCursorTime, useTimeline } from '@/timeline/timeline';
import { ColumnHeader } from '@/widgets/table/column-header';
import { type Column, fieldAt, tableColumns } from '@/widgets/table/columns';
import { countAtOrBefore, createTimeMerger } from '@/widgets/table/rows';
import type { WidgetProps } from '@/widgets/widget-type';
import './table.css';
import { noDataText, useNoData } from '@/widgets/no-data-state';

const rowHeight = 24;
const timeWidth = `calc(8ch + 2 * ${spacingVars['--spacing-2']})`;

const styles = stylex.create({
	root: {
		height: '100%',
		overflow: 'auto',
		fontFamily: typographyVars['--font-family-code'],
		fontSize: textSizeVars['--font-size-sm'],
	},
	// As wide as the columns, so the time column stays in view while scrolling to the last of them
	content: { minWidth: 'min-content' },
	grid: { display: 'grid', minWidth: 'min-content' },
	header: {
		fontFamily: typographyVars['--font-family-body'],
		position: 'sticky',
		top: 0,
		zIndex: 2,
		backgroundColor: colorVars['--color-background-card'],
		borderBottomWidth: 1,
		borderBottomStyle: 'solid',
		borderBottomColor: colorVars['--color-border'],
	},
	rows: { position: 'relative' },
	row: {
		position: 'absolute',
		insetInline: 0,
		top: 0,
		height: rowHeight,
		alignItems: 'center',
	},
	cell: {
		minWidth: 0,
		overflow: 'hidden',
		paddingInline: spacingVars['--spacing-2'],
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
		userSelect: 'text',
	},
	end: { textAlign: 'end', fontVariantNumeric: 'tabular-nums' },
	// Values that didn't change since the row before are dimmed, so changes stand out
	held: { color: colorVars['--color-text-secondary'] },
	// Isn't selectable, so copying values copies only values
	time: {
		display: 'flex',
		alignItems: 'center',
		justifyContent: 'flex-end',
		paddingInline: spacingVars['--spacing-2'],
		color: colorVars['--color-text-secondary'],
		fontVariantNumeric: 'tabular-nums',
		userSelect: 'none',
	},
	// One sticky column holds every row's time, since a sticky cell per row makes the browser composite each row on its
	// own. Pointer events go through to the rows under it, so clicking or hovering a time still hits its row.
	timeColumn: {
		position: 'sticky',
		insetInlineStart: 0,
		zIndex: 1,
		width: timeWidth,
		height: '100%',
		backgroundColor: colorVars['--color-background-card'],
		pointerEvents: 'none',
	},
	timeCell: {
		position: 'absolute',
		top: 0,
		insetInline: 0,
		height: rowHeight,
	},
	timeHeader: {
		position: 'sticky',
		insetInlineStart: 0,
		zIndex: 1,
		backgroundColor: colorVars['--color-background-card'],
		gridColumn: 1,
		gridRow: '1 / -1',
		alignItems: 'flex-end',
		lineHeight: '32px',
	},
	empty: {
		padding: spacingVars['--spacing-2'],
		fontFamily: typographyVars['--font-family-body'],
		color: colorVars['--color-text-secondary'],
		textWrap: 'balance',
	},
});

export function TableWidget({ bindings }: WidgetProps) {
	const noData = useNoData(bindings);
	const dataVersion = useDataVersion();
	const time = useCursorTime();
	const range = useTimeRange();
	const { seekRevision } = useTimeline();
	const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
	// The time column is outside the rows, so it tints the hovered row's time from this
	const [hoveredRow, setHoveredRow] = useState(-1);

	const toggle = (path: string) =>
		setExpanded((previous) => {
			const next = new Set(previous);
			if (!next.delete(path)) {
				next.add(path);
			}
			return next;
		});

	// The same columns while the virtualizer re-renders, so cells only re-render when their row or values change. Samples
	// are mutated in place, so new data makes new columns.
	const visible = useVisibleEntries();
	const preferences = usePreferredUnits();
	const targets = useMemo(() => preferredTargets(preferences), [preferences]);
	const { columns, leaves } = useMemo(
		() => tableColumns(bindings, visible, targets, expanded, time),
		// oxlint-disable-next-line react-hooks/exhaustive-deps
		[bindings, visible, targets, expanded, time, dataVersion],
	);
	const headerRows = Math.max(...columns.map((column) => column.depth)) + 1;

	const [mergeTimes] = useState(createTimeMerger);
	const sources = useMemo(
		() => bindings.flatMap(({ entry, others }) => (entry ? [entry, ...others.map((other) => other.entry)] : [])),
		[bindings],
	);
	const times = mergeTimes(sources.map(({ samples }) => samples));
	// The cursor's row, the latest at or before it, -1 before the first row
	const cursorRow = time === undefined ? -1 : countAtOrBefore(times, time) - 1;

	const scrollElement = useRef<HTMLDivElement>(null);
	const rowsElement = useRef<HTMLDivElement>(null);
	// Rows start below the header, which also covers the top of the table while it's scrolled
	const headerHeight = rowsElement.current?.offsetTop ?? 0;
	// react-doctor-disable-next-line react-hooks-js/incompatible-library -- React Compiler skips this component rather than memoizing the mutable virtualizer
	const virtualizer = useVirtualizer({
		count: times.length,
		getScrollElement: () => scrollElement.current,
		estimateSize: () => rowHeight,
		overscan: 10,
		scrollMargin: headerHeight,
		scrollPaddingStart: headerHeight,
		// No rows until the virtualizer measures the table on mount and re-renders before the first frame, since rows for a
		// guessed size are mostly thrown away
		initialOffset: () => Math.max((cursorRow + 1) * rowHeight - window.innerHeight, 0),
	});

	// Moving the cursor brings its row into view, while playback and live data only keep it in view, so the table can be
	// scrolled away from it while they move the cursor
	const shown = useRef({ row: -1, seekRevision: -1 });
	useLayoutEffect(() => {
		const element = scrollElement.current!;
		const previous = shown.current;
		if (previous.row === cursorRow && previous.seekRevision === seekRevision) {
			return;
		}
		const inView = (row: number) =>
			(row + 1) * rowHeight > element.scrollTop &&
			headerHeight + row * rowHeight < element.scrollTop + element.clientHeight;
		const row = Math.max(cursorRow, 0);
		if (previous.seekRevision !== seekRevision) {
			// Centered to show the rows around it, unless it's already in view, ex. the row was clicked
			if (!inView(row)) {
				virtualizer.scrollToIndex(row, { align: 'center' });
			}
		} else if (inView(previous.row)) {
			virtualizer.scrollToIndex(row, { align: 'auto' });
		}
		shown.current = { row: cursorRow, seekRevision };
	});

	// The header and each row are separate grids, so the time column has a fixed width to line up. Value columns share
	// the rest, and scroll sideways once they'd be narrower than 9rem. Rows leave room for the time column with padding.
	const valueColumns = `repeat(${leaves.length}, minmax(9rem, 1fr))`;
	const virtualItems = virtualizer.getVirtualItems();

	return (
		<div ref={scrollElement} {...stylex.props(styles.root)}>
			<div {...stylex.props(styles.content)}>
				<div
					{...stylex.props(styles.grid, styles.header)}
					style={{
						gridTemplateColumns: `${timeWidth} ${valueColumns}`,
						gridTemplateRows: `repeat(${headerRows}, auto)`,
					}}
				>
					<div {...stylex.props(styles.time, styles.timeHeader)}>Time</div>
					{columns.map((column) => (
						<ColumnHeader
							key={column.path}
							column={column}
							headerRows={headerRows}
							expanded={column.expandable && expanded.has(column.path)}
							onToggle={() => toggle(column.path)}
						/>
					))}
				</div>
				{times.length === 0 ? (
					<p {...stylex.props(styles.empty)}>{noData ? noDataText(noData) : 'No values'}</p>
				) : (
					<div
						ref={rowsElement}
						{...stylex.props(styles.rows)}
						style={{ height: virtualizer.getTotalSize() }}
						onPointerLeave={() => setHoveredRow(-1)}
					>
						<div {...stylex.props(styles.timeColumn)}>
							{virtualItems.map((item) => (
								<span
									key={item.key}
									data-table-time
									data-cursor={item.index === cursorRow || undefined}
									data-hovered={item.index === hoveredRow || undefined}
									{...stylex.props(styles.time, styles.timeCell)}
									style={{ transform: `translateY(${item.start - headerHeight}px)` }}
								>
									{formatTime(times[item.index]!, range?.start ?? 0)}
								</span>
							))}
						</div>
						{virtualItems.map((item) => {
							const rowTime = times[item.index]!;
							// Clicking a row is a pointer shortcut for moving the cursor, which the timeline does from the keyboard
							// oxlint-disable jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
							return (
								// react-doctor-disable-next-line react-doctor/no-static-element-interactions
								<div
									key={item.key}
									data-table-row
									data-cursor={item.index === cursorRow || undefined}
									{...stylex.props(styles.grid, styles.row)}
									style={{
										gridTemplateColumns: valueColumns,
										paddingInlineStart: timeWidth,
										transform: `translateY(${item.start - headerHeight}px)`,
									}}
									onPointerEnter={() => setHoveredRow(item.index)}
									onClick={() => {
										// Selecting values shouldn't move the cursor
										if (window.getSelection()?.isCollapsed !== false) {
											seek(rowTime);
										}
									}}
								>
									{leaves.map((column) => (
										<ValueCell key={column.path} column={column} time={rowTime} dataVersion={dataVersion} />
									))}
								</div>
							);
							// oxlint-enable jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
						})}
					</div>
				)}
			</div>
		</div>
	);
}

/** A column's value at a row, dimmed unless the entry logged a different value at that row's time */
const ValueCell = memo(
	function ValueCell({
		column: { samples, fields, align, format },
		time,
	}: {
		column: Column;
		time: number;
		dataVersion: number;
	}) {
		const index = samples?.indexAtOrBefore(time) ?? -1;
		if (!samples || index < 0) {
			return <span {...stylex.props(styles.cell)} />;
		}
		const at = (i: number) => formatValue(fieldAt(samples.value(i), fields), format);
		const text = at(index);
		const changed = samples.timestamps[index] === time && (index === 0 || at(index - 1) !== text);
		return <span {...stylex.props(styles.cell, align === 'end' && styles.end, !changed && styles.held)}>{text}</span>;
	},
	(previous, next) =>
		// Each video frame rebuilds columns at the cursor. Only reformat a row if its data or field changed.
		previous.time === next.time &&
		previous.dataVersion === next.dataVersion &&
		previous.column.samples === next.column.samples &&
		previous.column.align === next.column.align &&
		previous.column.format?.targets === next.column.format?.targets &&
		shallow(previous.column.fields, next.column.fields),
);

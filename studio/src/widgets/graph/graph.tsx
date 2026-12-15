import { useSelector } from '@tanstack/react-store';
import type { BandHover } from './tooltip-side';
import 'uplot/dist/uPlot.min.css';
import * as stylex from '@stylexjs/stylex';
import { colorModeStore, usePreferredUnits } from '@/settings';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { seriesUnits } from '@/widgets/graph/axis-units';
import { BandRow } from '@/widgets/graph/band-row';
import { DropZones } from '@/widgets/graph/drop-zones';
import { subscribeData } from '@/data/data-store';
import { rowSize, hoveredCommand } from '@/widgets/graph/bands';
import { bandPalette, darkBandPalette, type ColorAssignments } from '@/widgets/graph/colors';
import { AxisUnit, GraphLegend } from '@/widgets/graph/graph-legend';
import { GraphOverlay } from '@/widgets/graph/graph-overlay';
import { GraphTooltip } from '@/widgets/graph/graph-tooltip';
import { axisWidth, edgeInset, type PlotSeries } from '@/widgets/graph/plot';
import { graphSection, schedulerType } from '@doglog/dashboards/widgets/graph/roles';
import { TimeAxis } from '@/widgets/graph/time-axis';
import { type GraphElements, useGraphDrawing } from '@/widgets/graph/use-graph-drawing';
import { useGraphPointer } from '@/widgets/graph/use-graph-pointer';
import { resetView, useGraphShown } from '@/widgets/graph/view';
import { useWidgetMenu } from '@/panes/widget-menu';
import { WidgetNoData } from '@/widgets/no-data';
import { bindingColor, sourceDash } from '@/widgets/series-color';
import type { WidgetProps } from '@/widgets/widget-type';

const styles = stylex.create({
	graph: {
		position: 'relative',
		display: 'flex',
		height: '100%',
		flexDirection: 'column',
	},
	body: {
		position: 'relative',
		display: 'flex',
		minHeight: 0,
		flex: 1,
		flexDirection: 'column',
	},
	interactive: {
		cursor: 'crosshair',
		touchAction: 'none',
	},
	plot: {
		minHeight: '6rem',
		flex: 1,
		overflow: 'hidden',
		contain: 'strict',
	},
	bands: {
		position: 'relative',
		flexShrink: 0,
	},
	bandsCanvas: {
		pointerEvents: 'none',
		position: 'absolute',
		top: 0,
	},
	spacer: {
		flex: 1,
	},
});

export function Graph({ bindings, options }: WidgetProps) {
	const [assignments] = useState<ColorAssignments>(() => new Map());

	// oxlint-disable-next-line studio/no-manual-memo -- React Compiler skips the component without it
	const { plotted, bandBindings } = useMemo(() => {
		const lines = bindings.filter((binding) => graphSection(binding.role) !== 'bands');
		return { plotted: lines, bandBindings: bindings.filter((binding) => graphSection(binding.role) === 'bands') };
	}, [bindings]);
	const units = seriesUnits(plotted, usePreferredUnits(), options['angleWrap']);
	const series = plotted.flatMap((binding, index): PlotSeries[] => {
		const line = {
			binding: binding.id,
			axis: graphSection(binding.role) === 'right' ? ('y2' as const) : ('y' as const),
			color: bindingColor(binding, index),
			hidden: binding.hidden,
			...units.units.get(binding.id)!,
		};
		return binding.entry
			? [
					{ ...line, id: binding.id, entry: binding.entry, dash: sourceDash(binding.source?.index ?? 0) },
					...binding.others.map((other) => ({
						...line,
						id: `${binding.id}:${other.source.id}`,
						entry: other.entry,
						dash: sourceDash(other.source.index),
					})),
				]
			: [];
	});
	const hasData = bindings.some((binding) => binding.entry !== undefined);
	const hasPlot = plotted.length > 0;
	const { bandEntries, rows, bandsHeight, leftInset } = useBandRows(bandBindings, hasPlot);
	const hasRight = series.some((line) => line.axis === 'y2');
	const insets = { left: leftInset, right: hasRight ? axisWidth : edgeInset };

	const graphRef = useRef<HTMLDivElement>(null!);
	const plotRef = useRef<HTMLDivElement>(null);
	const bandsRef = useRef<HTMLCanvasElement>(null);
	const areaRef = useRef<HTMLDivElement>(null);
	const gapsRef = useRef<HTMLDivElement>(null);
	const cursorLineRef = useRef<HTMLDivElement>(null);
	const hoverLineRef = useRef<HTMLDivElement>(null);
	const hoverDeltaRef = useRef<HTMLDivElement>(null);
	const hoverDotsRef = useRef<HTMLDivElement>(null);
	// Refs never change, so drawing only starts over when the entries or palette do
	const elements: GraphElements = {
		plot: plotRef,
		bands: bandsRef,
		area: areaRef,
		gaps: gapsRef,
		cursorLine: cursorLineRef,
		hoverLine: hoverLineRef,
		hoverDelta: hoverDeltaRef,
		hoverDots: hoverDotsRef,
	};
	// Unit labels go above the y-axes
	const plotTop = units.axes.y === undefined && units.axes.y2 === undefined ? edgeInset : 20;
	// The timeline bar marks the time graphs show
	useGraphShown();
	const palette = useSelector(colorModeStore) === 'dark' ? darkBandPalette : bandPalette;
	const graph = useGraphDrawing(elements, series, bandEntries, palette, assignments, plotTop, hasData);
	useWidgetMenu(() => ({
		actions: [
			{
				label: 'Reset view',
				onSelect: () => {
					graph.current.setManual('y');
					graph.current.setManual('y2');
					resetView();
				},
			},
		],
	}));
	const body = useRef<HTMLDivElement>(null!);
	const { bandHover, pointerAt, selection, pinned, handlers } = useGraphPointer(
		body,
		areaRef,
		bandsRef,
		graph,
		hasData,
	);
	/**
	 * Where the graph is in the window when hovered, clicked, or resized while the tooltip is pinned, since the tooltip is
	 * drawn over the whole window. `undefined` while hidden, ex. by another pane that's zoomed.
	 */
	const [origin, setOrigin] = useState<{ left: number; top: number; width: number }>();
	// oxlint-disable-next-line studio/no-manual-memo -- Effects depend on it, and `react-hooks/exhaustive-deps` can't tell that React Compiler memoizes it
	const measureOrigin = useCallback(() => {
		if (!body.current.checkVisibility()) {
			setOrigin(undefined);
			return;
		}
		const { left, top, width } = body.current.getBoundingClientRect();
		setOrigin((previous) =>
			previous?.left === left && previous.top === top && previous.width === width ? previous : { left, top, width },
		);
	}, []);
	useEffect(() => {
		if (!pinned) {
			return undefined;
		}
		let stopped = false;
		const observer = new ResizeObserver(() => {
			// Panes slide back in when a zoomed pane is restored, moving the graph without resizing it, so it's measured
			// once it lands
			const moving = document
				.getAnimations()
				.filter(
					(animation) =>
						animation.effect instanceof KeyframeEffect && animation.effect.target?.contains(body.current) === true,
				);
			if (moving.length === 0) {
				measureOrigin();
				return;
			}
			setOrigin(undefined);
			void Promise.all(moving.map((animation) => animation.finished)).then(
				() => !stopped && measureOrigin(),
				// Canceled by another layout change, which the observer sees
				() => undefined,
			);
		});
		observer.observe(body.current);
		return () => {
			stopped = true;
			observer.disconnect();
		};
	}, [measureOrigin, pinned]);

	const hovered = hoveredBand(rows, bandHover);
	const command = hovered?.command;
	useEffect(() => {
		graph.current.highlightCommand(command);
	}, [graph, command]);
	const highlight = (bindingId: string | undefined) => graph.current.highlight(bindingId);
	const measurePointerOrigin = hasData ? measureOrigin : undefined;
	return (
		<div ref={graphRef} {...stylex.props(styles.graph)}>
			<GraphLegend graphRef={graphRef} plotted={plotted} onHighlight={highlight} />
			<div
				ref={body}
				{...stylex.props(styles.body, hasData && styles.interactive)}
				{...handlers}
				onPointerDownCapture={measurePointerOrigin}
				onPointerMoveCapture={measurePointerOrigin}
			>
				{hasPlot && (
					// Contained so uPlot resizing its elements, then measuring, doesn't lay out the whole page again every frame
					// while panes resize
					<div style={{ marginLeft: leftInset - axisWidth }} ref={plotRef} {...stylex.props(styles.plot)} />
				)}
				{hasPlot && <WidgetNoData bindings={bindings} overlay />}
				{hasPlot && <AxisUnit label={units.axes.y} side="left" offset={leftInset - axisWidth} />}
				{hasRight && <AxisUnit label={units.axes.y2} side="right" />}
				<div {...stylex.props(styles.bands)} style={{ height: bandsHeight }}>
					{rows.map(({ binding, top, height }) => (
						<BandRow key={binding.id} binding={binding} top={top} height={height} insets={insets} />
					))}
					<canvas
						ref={bandsRef}
						// Canvases don't stretch between `left` and `right` like other elements, so set the width
						{...stylex.props(styles.bandsCanvas)}
						style={{
							left: insets.left,
							width: `calc(100% - ${insets.left + insets.right}px)`,
							height: bandsHeight,
						}}
					/>
				</div>
				{!hasPlot && <div {...stylex.props(styles.spacer)} />}
				<GraphOverlay
					areaRef={areaRef}
					gapsRef={gapsRef}
					hoverLineRef={hoverLineRef}
					cursorLineRef={cursorLineRef}
					hoverDotsRef={hoverDotsRef}
					hoverDeltaRef={hoverDeltaRef}
					series={series}
					selection={selection}
					plotted={plotted}
					units={units.units}
					insets={insets}
					deltaHidden={!pointerAt || selection !== undefined}
					deltaBottom={(hasPlot ? bandsHeight : 0) + 8}
				/>
				<GraphTooltip
					bandHover={hovered?.hover}
					bandEntry={hovered?.entry}
					palette={palette}
					assignments={assignments}
					at={pointerAt}
					pinned={pinned}
					origin={origin}
					plotted={plotted}
					units={units.units}
					insets={insets}
				/>
				<DropZones bandsHeight={bandsHeight} />
			</div>
			<TimeAxis leftInset={insets.left} rightInset={insets.right} empty={!hasData} />
		</div>
	);
}

function useBandRows(bandBindings: WidgetProps['bindings'], hasPlot: boolean) {
	const bandEntries = bandBindings.map((binding) => binding.entry);
	// Only new lanes resize a scheduler row during streaming.
	const sizes = useSyncExternalStore(subscribeData, () => bandEntries.map((entry) => rowSize(entry)).join(','));
	const heights = sizes.split(',').map(Number);
	let bandsHeight = 0;
	const rows = [];
	for (const [index, binding] of bandBindings.entries()) {
		const top = bandsHeight;
		const height = heights[index]!;
		bandsHeight += height;
		rows.push({ binding, top, height });
	}

	const leftInset = bandEntries.some((entry) => entry?.type === schedulerType) ? 112 : hasPlot ? axisWidth : edgeInset;
	return { bandEntries, rows, bandsHeight, leftInset };
}

function hoveredBand(rows: ReturnType<typeof useBandRows>['rows'], hover: BandHover | undefined) {
	if (!hover) {
		return undefined;
	}
	const row = rows.find(({ top, height }) => hover.y >= top && hover.y < top + height);
	if (!row) {
		return undefined;
	}
	const { entry } = row.binding;
	const local = { ...hover, top: hover.top + row.top, y: hover.y - row.top };
	return { entry, hover: local, command: entry?.type === schedulerType ? hoveredCommand(entry, local) : undefined };
}

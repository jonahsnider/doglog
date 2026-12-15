import { drawCommands, schedulerLanes } from './command-bands';
import type { BandHover } from './tooltip-side';
import { formatTime } from '@/timeline/format-time';
import { schedulerType } from '@doglog/dashboards/widgets/graph/roles';
import { commandTiming, firstRun, type Run } from './scheduler';
import { sourceData, sourceList, type Sources } from '@/data/source-store';
import type { Entry, TimeRange } from '@/data/data-store';
import { formatValue } from '@/data/format-value';
import { bandColor, type BandPalette, bandTextColor, type ColorAssignments } from '@/widgets/graph/colors';

// Each row has a label above one or more lanes. Heights are in pixels.
const rowHeight = 44;
export const labelHeight = 16;
export const bandTop = 18;
export const bandHeight = 20;
export const laneHeight = bandHeight + 3;

export function rowSize(entry: Entry | undefined) {
	return rowHeight + (entry?.type === schedulerType ? Math.max(0, schedulerLanes(entry).length - 1) * laneHeight : 0);
}

/** The period of unchanged value around `time`, or `undefined` before the first sample */
function bandAt(entry: Entry, time: number, end: number) {
	const { samples } = entry;
	const { timestamps, length } = samples;
	const index = samples.indexAtOrBefore(time);
	if (index < 0) {
		return undefined;
	}

	const value = samples.value(index);
	let first = index;
	while (first > 0 && samples.value(first - 1) === value) {
		first--;
	}
	let next = index + 1;
	while (next < length && samples.value(next) === value) {
		next++;
	}
	return { value, start: timestamps[first]!, end: next < length ? timestamps[next]! : end };
}

/** How many times the value changes from `start` to `end` */
function changesIn(entry: Entry, start: number, end: number): number {
	const { samples } = entry;
	const { timestamps, length } = samples;
	let changes = 0;
	for (let index = Math.max(1, samples.indexAtOrAfter(start)); index < length && timestamps[index]! <= end; index++) {
		if (samples.value(index) !== samples.value(index - 1)) {
			changes++;
		}
	}
	return changes;
}

/** Diagonal stripes for pixels where the value changes more than once, so no band's color hides the others */
function hatch(context: CanvasRenderingContext2D, background: string): CanvasPattern {
	const tile = new OffscreenCanvas(6, 6);
	const tileContext = tile.getContext('2d')!;
	tileContext.fillStyle = background;
	tileContext.fillRect(0, 0, 6, 6);
	tileContext.strokeStyle = 'rgb(0 0 0 / 35%)';
	tileContext.beginPath();
	tileContext.moveTo(-1, 7);
	tileContext.lineTo(7, -1);
	tileContext.stroke();
	return context.createPattern(tile, 'repeat')!;
}

/**
 * Shade the parts of `view` the live session was disconnected for across the whole graph, one span in `container` for
 * each, reusing them from the last call
 */
export function placeGaps(container: HTMLDivElement, gaps: readonly TimeRange[], view: TimeRange, width: number): void {
	const visible = gaps.filter((gap) => gap.end > view.start && gap.start < view.end);
	while (container.childElementCount < visible.length) {
		const span = document.createElement('div');
		Object.assign(span.style, {
			position: 'absolute',
			top: '0',
			bottom: '0',
			left: '0',
			backgroundColor: 'color-mix(in srgb, var(--color-text-secondary) 12%, transparent)',
		});
		container.append(span);
	}
	while (container.childElementCount > visible.length) {
		container.lastElementChild!.remove();
	}
	const spans = container.querySelectorAll('div');
	const toX = (time: number) =>
		((Math.min(Math.max(time, view.start), view.end) - view.start) / (view.end - view.start)) * width;
	for (const [index, gap] of visible.entries()) {
		const left = toX(gap.start);
		spans[index]!.style.transform = `translateX(${left}px)`;
		spans[index]!.style.width = `${toX(gap.end) - left}px`;
	}
}

/** Move `line` to `time` in `view`, hidden outside it, and return its x position */
export function placeLine(
	line: HTMLDivElement,
	time: number | undefined,
	view: { start: number; end: number },
	width: number,
): number | undefined {
	const visible = time !== undefined && time >= view.start && time <= view.end;
	line.hidden = !visible;
	if (!visible) {
		return undefined;
	}
	const x = ((time - view.start) / (view.end - view.start)) * width;
	line.style.transform = `translateX(${x}px)`;
	return x;
}

/** Draw each entry's bands across `view`, on a canvas as wide as the plot and as tall as the rows */
export function drawBands(
	canvas: HTMLCanvasElement,
	entries: readonly (Entry | undefined)[],
	view: TimeRange,
	/** When the live session was disconnected, left empty */
	gaps: readonly TimeRange[],
	assignments: ColorAssignments,
	palette: BandPalette,
	hovered: Run | undefined,
): void {
	const width = canvas.clientWidth;
	const height = canvas.clientHeight;
	const scale = devicePixelRatio;
	if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
		canvas.width = Math.round(width * scale);
		canvas.height = Math.round(height * scale);
	}

	const context = canvas.getContext('2d')!;
	context.setTransform(scale, 0, 0, scale, 0, 0);
	context.clearRect(0, 0, width, height);
	// Ex. a graph without bands. Chromium can't make the hatch pattern for an empty canvas.
	if (width === 0 || height === 0) {
		return;
	}
	context.font = `500 11px ${getComputedStyle(canvas).fontFamily}`;
	context.textBaseline = 'middle';
	const busy = hatch(context, palette.false);
	const toX = (time: number) => ((time - view.start) / (view.end - view.start)) * width;

	let top = 0;
	for (const entry of entries) {
		const y = top + bandTop;
		top += rowSize(entry);
		if (!entry) {
			continue;
		}

		const { samples } = entry;
		const { timestamps, length } = samples;
		if (entry.type === schedulerType) {
			drawCommands(context, entry, view, y, toX, assignments, palette, { bandHeight, laneHeight, hovered });
			continue;
		}
		const first = Math.max(0, samples.indexAtOrBefore(view.start));
		// Changes narrower than a pixel are gathered until a wider band, then drawn hatched
		let narrow: { start: number; end: number; count: number } | undefined;
		const drawNarrow = () => {
			if (narrow) {
				const start = Math.floor(narrow.start);
				context.fillStyle = busy;
				context.fillRect(start, y, Math.max(Math.ceil(narrow.end) - start, 1), bandHeight);
				narrow = undefined;
			}
		};

		let index = first;
		while (index < length && timestamps[index]! <= view.end) {
			const value = samples.value(index);
			let next = index + 1;
			while (next < length && samples.value(next) === value) {
				next++;
			}

			const x = toX(Math.max(timestamps[index]!, view.start));
			const end = toX(next < length ? Math.min(timestamps[next]!, view.end) : view.end);
			if (end - x < 1) {
				narrow = narrow ? { ...narrow, end, count: narrow.count + 1 } : { start: x, end, count: 1 };
				index = next;
				continue;
			}
			if (narrow?.count === 1) {
				// A single narrow band keeps its color
				context.fillStyle = bandColor(assignments, palette, entry, samples.value(index - 1));
				context.fillRect(Math.floor(narrow.start), y, 1, bandHeight);
				narrow = undefined;
			}
			drawNarrow();

			const left = Math.round(x);
			const bandWidth = Math.round(end) - left;
			context.fillStyle = bandColor(assignments, palette, entry, value);
			// A 1px gap separates neighboring bands, in case two values share a color
			context.fillRect(left, y, bandWidth > 2 ? bandWidth - 1 : bandWidth, bandHeight);
			if (bandWidth > 12) {
				// Booleans shorten to t or f when true or false doesn't fit
				const text = [formatValue(value), ...(typeof value === 'boolean' ? [value ? 't' : 'f'] : [])].find(
					(label) => context.measureText(label).width + 8 <= bandWidth,
				);
				if (text !== undefined) {
					context.fillStyle = bandTextColor;
					context.fillText(text, left + 4, y + bandHeight / 2);
				}
			}
			index = next;
		}
		drawNarrow();
	}

	for (const gap of gaps) {
		const left = toX(gap.start);
		context.clearRect(left, 0, toX(gap.end) - left, height);
	}
}

export function hoveredCommand(entry: Entry, hover: BandHover) {
	const y = hover.y - bandTop;
	if (y < 0 || y % laneHeight >= bandHeight) {
		return undefined;
	}
	const lane = schedulerLanes(entry)[Math.floor(y / laneHeight)]?.runs;
	if (!lane) {
		return undefined;
	}
	const index = firstRun(lane, hover.time);
	const run = lane[index];
	if (run && run.start <= hover.time) {
		return run;
	}
	// A command shorter than a pixel still has a one-pixel band.
	return [lane[index - 1], run].find(
		(item) =>
			item !== undefined && item.end - item.start < hover.pixel && Math.abs(hover.time - item.start) <= hover.pixel / 2,
	);
}

export function bandDetails(entry: Entry, hover: BandHover, range: TimeRange, sources: Sources) {
	const time = (t: number) => formatTime(t, range.start);
	if (entry.type === schedulerType) {
		const run = hoveredCommand(entry, hover);
		if (!run) {
			return undefined;
		}
		const source = sourceList(sources).find((item) => sourceData(item)?.entries.get(entry.name) === entry);
		const { time: interval, duration } = commandTiming(run, range.start, source?.status);
		return {
			value: run.name,
			label: run.name,
			id: run.id,
			parent: run.parent,
			outcome: run.outcome,
			time: interval,
			duration,
		};
	}
	const band = bandAt(entry, hover.time, range.end);
	if (!band) {
		return undefined;
	}
	const from = hover.time - hover.pixel / 2;
	const to = hover.time + hover.pixel / 2;
	const changes = changesIn(entry, from, to);
	return changes > 1
		? { value: undefined, label: `${changes} changes`, time: `${time(from)} - ${time(to)}` }
		: { value: band.value, label: formatValue(band.value), time: `${time(band.start)} - ${time(band.end)}` };
}

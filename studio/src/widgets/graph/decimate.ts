import type { TimeRange } from '@/data/data-store';
import { NumberSamples, type Samples } from '@/data/samples';

const sparsePixels = 6;
/** Samples at least this many pixels apart are marked, only when zoomed far in so they don't clutter the graph */
const markedPixels = 16;

/** Points of a step line, in the shape uPlot takes for a faceted series */
export type StepLine = {
	xs: number[];
	/** `null` breaks the line, ex. where the live session was disconnected */
	ys: (number | null)[];
	/** Indexes of `xs` and `ys` that are logged samples, empty when they're too dense to mark */
	samples: number[];
	/** The samples read to pick the points, and their lowest and highest logged values, see `wholeExtent()` */
	read: SampleExtent;
};

/** The lowest and highest logged values of the samples from index `first` to `last` */
export type SampleExtent = { first: number; last: number; min: number; max: number };

function isSparse(count: number, pixels: number): boolean {
	return count * sparsePixels <= pixels;
}

/** Whether samples are far enough apart to mark each one, `count` samples across `pixels` */
function isMarked(count: number, pixels: number): boolean {
	return count * markedPixels <= pixels;
}

/**
 * The points to draw a numeric entry's step line across `view`, `pixels` wide. Starts at the sample before the view so the
 * held value is drawn from the left edge, and holds the last value until `holdUntil`, ex. the end of the source.
 * Dense samples are thinned to each pixel column's first, lowest, highest, and last values, so spikes stay visible.
 * Columns are a power of two wide and line up with time zero, so slowly panning or zooming doesn't reshuffle which
 * samples are kept and make the line wobble. They're up to a pixel wide, so up to two fit in each.
 * The line holds its value until the start of each gap in `gaps`, or until a value that isn't finite, then breaks until
 * the next sample.
 */
export function stepLine(
	samples: Samples,
	view: TimeRange,
	pixels: number,
	holdUntil: number,
	/** Converts values, ex. to another unit, before thinning */
	convert: (value: number) => number = (value) => value,
	/** When nothing was received, sorted */
	gaps: readonly TimeRange[] = [],
	turn?: number,
): StepLine {
	const { timestamps } = samples;
	const first = Math.max(0, samples.indexAtOrBefore(view.start));
	const after = samples.indexAtOrAfter(view.end);
	const last = Math.min(samples.length - 1, after);
	const read: SampleExtent = { first, last, min: Infinity, max: -Infinity };
	const line: StepLine = { xs: [], ys: [], samples: [], read };
	if (last < first) {
		return line;
	}

	const sparse = isSparse(last - first + 1, pixels);
	const marked = isMarked(last - first + 1, pixels);
	const columnWidth = 2 ** Math.floor(Math.log2((view.end - view.start) / Math.max(pixels, 1)));
	let column = Number.NaN;
	let low = 0;
	let high = 0;
	let lowFirst = true;
	let lastValue = 0;
	const flush = () => {
		if (!Number.isNaN(column)) {
			// The column's first value is already in, the rest share its x so they're drawn as one vertical stroke
			const x = line.xs.at(-1)!;
			line.xs.push(x, x, x);
			line.ys.push(lowFirst ? low : high, lowFirst ? high : low, lastValue);
		}
	};

	let gapIndex = 0;
	/** Hold the line's value until `time` and break it there, if the line has started and hasn't reached it yet */
	const breakAt = (time: number): boolean => {
		if (line.xs.length === 0 || line.xs.at(-1)! > time || line.ys.at(-1) === null) {
			return false;
		}
		flush();
		column = Number.NaN;
		line.xs.push(time, time);
		line.ys.push(line.ys.at(-1)!, null);
		return true;
	};

	// In a dense line, an unchanged run contributes once per pixel column. Keep every point when marking samples or crossing gaps.
	const runs =
		!sparse && columnWidth > 0 && gaps.length === 0 && samples instanceof NumberSamples && samples.changes
			? samples
			: undefined;
	for (let index = first; index <= last; index++) {
		const logged = samples.value(index);
		if (typeof logged !== 'number') {
			continue;
		}
		// Undefined values, ex. a computed entry dividing by zero, break the line until the next value
		if (!Number.isFinite(logged)) {
			breakAt(timestamps[index]!);
			continue;
		}
		if (logged < read.min) {
			read.min = logged;
		}
		if (logged > read.max) {
			read.max = logged;
		}
		const value = convert(logged);
		const time = timestamps[index]!;
		while (gapIndex < gaps.length && gaps[gapIndex]!.end <= time) {
			breakAt(gaps[gapIndex++]!.start);
		}
		// Split before thinning so a single column can't join opposite sides of the wrap.
		if (turn !== undefined && line.ys.length > 0 && Math.abs(value - lastValue) > turn / 2) {
			// Repeated crossings within a pixel need just one break and the final held value.
			if (!sparse && line.ys.at(-2) === null && Math.floor(time / columnWidth) === column) {
				line.ys[line.ys.length - 1] = value;
				low = value;
				high = value;
				lastValue = value;
				continue;
			}
			breakAt(time);
		}
		if (sparse) {
			lastValue = value;
			if (marked) {
				line.samples.push(line.xs.length);
			}
			line.xs.push(time);
			line.ys.push(value);
			continue;
		}

		const valueColumn = Math.floor(time / columnWidth);
		if (valueColumn === column) {
			if (value < low) {
				low = value;
				lowFirst = false;
			} else if (value > high) {
				high = value;
				lowFirst = true;
			}
		} else {
			flush();
			column = valueColumn;
			low = value;
			high = value;
			lowFirst = true;
			line.xs.push(time);
			line.ys.push(value);
		}
		lastValue = value;
		if (runs) {
			const next = runs.nextChange(index);
			if (next > index + 1) {
				const edge = (valueColumn + 1) * columnWidth;
				if (timestamps[next - 1]! < edge) {
					index = next - 1;
				} else if (timestamps[index + 1]! < edge) {
					index = samples.indexAtOrAfter(edge) - 1;
				}
			}
		}
	}
	flush();

	// Hold the last value to the end of the source, or the edge of the view, unless a gap starts first
	const end = Math.min(holdUntil, view.end);
	const gap = gaps.slice(gapIndex).find((other) => other.start < end);
	if (gap && breakAt(gap.start)) {
		return line;
	}
	if (line.xs.length > 0 && line.xs.at(-1)! < end) {
		line.xs.push(end);
		line.ys.push(line.ys.at(-1)!);
	}
	return line;
}

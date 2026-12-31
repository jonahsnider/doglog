import { ComputedEntry } from '@/data/computed-entry';
import { DataSet } from '@/data/data-set';
import type { TimeRange } from '@/data/data-store';
import { readModePeriods } from '@/data/robot-modes';
import { createSamples, findEntry, type Value } from '@/data/samples';

/** A computed entry's value at one time (µs), `undefined` when it's missing */
export type PreviewSample = { readonly time: number; readonly value: Value | undefined };

const sampleCount = 5;
// Live sessions only preview recent data
const liveWindow = 30_000_000;

/**
 * Times (µs) spread across when the robot was enabled, or across the whole range when it never was, like the frames a
 * video encoder previews before encoding
 */
export function previewTimes(data: DataSet, live: boolean): number[] {
	const { timeRange } = data;
	if (timeRange === undefined) {
		return [];
	}
	const range = live ? { start: Math.max(timeRange.start, timeRange.end - liveWindow), end: timeRange.end } : timeRange;
	const enabled = readModePeriods(range, (name) => findEntry(data.entries, name), data.disconnectedTimes())
		.filter(({ mode }) => mode !== 'disabled' && mode !== 'estop')
		.map(({ start, end }) => ({ start: Math.max(start, range.start), end: Math.min(end, range.end) }))
		.filter(({ start, end }) => end > start);
	const spans: readonly TimeRange[] = enabled.length > 0 ? enabled : [range];
	const total = spans.reduce((sum, { start, end }) => sum + end - start, 0);
	if (total === 0) {
		return [range.start];
	}
	// The middle of each of 5 equal parts of the spans, so none lands on an edge
	return Array.from({ length: sampleCount }, (_, index) => {
		let offset = ((index + 0.5) / sampleCount) * total;
		for (const { start, end } of spans) {
			if (offset < end - start) {
				return Math.round(start + offset);
			}
			offset -= end - start;
		}
		return spans.at(-1)!.end;
	});
}

// Agent requests can target a different dashboard. Share the source histories but evaluate
// formulas against the requested dashboard without changing the displayed one.
export function dashboardDraft(
	data: DataSet,
	definitions: Parameters<DataSet['setDefinedFormulas']>[0],
	variables: ReadonlyMap<string, unknown>,
) {
	const draft = new DataSet(() => {});
	draft.start = data.start;
	draft.end = data.end;
	draft.gaps.push(...data.gaps);
	for (const [name, entry] of data.entries) {
		if (entry instanceof ComputedEntry) {
			if (!entry.defined) {
				draft.entries.set(name, new ComputedEntry(name, entry.formulas, entry.logged, draft));
			}
		} else {
			draft.entries.set(name, entry);
		}
	}
	draft.setDefinedFormulas(definitions, variables);
	return draft;
}

/** A computed entry for a formula that isn't saved yet, calculated from `data`'s entries */
export function draftEntry(data: DataSet, name: string, formula: string, unit: string | undefined): ComputedEntry {
	const formulas = createSamples('string');
	formulas.push(0, formula);
	return new ComputedEntry(name, formulas, unit === undefined ? {} : { unit }, data, true);
}

/** The entry's value at `time`, numbers that can't be calculated are missing */
export function valueAt(entry: ComputedEntry, time: number): Value | undefined {
	const value = entry.samples.valueAt(time);
	return typeof value === 'number' && Number.isNaN(value) ? undefined : value;
}

export function previewSamples(entry: ComputedEntry, data: DataSet, live: boolean): PreviewSample[] {
	return previewTimes(data, live).map((time) => ({ time, value: valueAt(entry, time) }));
}

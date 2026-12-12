// The time range every graph shows. Not saved: zooming is part of looking at data.
import { useSelector } from '@tanstack/react-store';
import { useEffect, useSyncExternalStore } from 'react';
import { createAtom } from '@tanstack/store';
import type { DataSet } from '@/data/data-set';
import { getSourceData, getTimeRange, subscribeData, type TimeRange, useTimeRange } from '@/data/data-store';
import { getTimeline, stopFollowing, subscribeTimeline } from '@/timeline/timeline';

/** Live sources show the newest 30 s until zoomed */
const defaultLiveWidth = 30_000_000;
/** Zooming in stops at 1 ms */
const minWidth = 1000;

type View = {
	/** The range picked by zooming or panning, the default range when `undefined` */
	range: TimeRange | undefined;
	liveWidth: number;
	/** The data the range was picked in, other data shows its default range */
	data: DataSet | undefined;
	/** The view carried over to a log, centered on where the cursor was when the time base changed */
	logRange: TimeRange | undefined;
};

const viewStore = createAtom<View>({
	range: undefined,
	liveWidth: defaultLiveWidth,
	data: undefined,
	logRange: undefined,
});

function clampRange(start: number, end: number, source: TimeRange): TimeRange {
	const sourceWidth = Math.max(source.end - source.start, minWidth);
	const width = Math.min(Math.max(end - start, minWidth), sourceWidth);
	const clampedStart = Math.min(Math.max(start, source.start), source.start + sourceWidth - width);
	return { start: clampedStart, end: clampedStart + width };
}

/** The time range graphs show, `undefined` until the source has data */
export function getViewRange(): TimeRange | undefined {
	const source = getTimeRange();
	if (source === undefined) {
		return undefined;
	}

	const { range, liveWidth, data, logRange } = viewStore.get();
	const picked = data === getSourceData() ? range : undefined;
	const { live, playback } = getTimeline();
	if (live && (playback === 'following' || picked === undefined)) {
		return clampRange(source.end - liveWidth, source.end, source);
	}
	const shown = picked ?? logRange ?? source;
	return clampRange(shown.start, shown.end, source);
}

function setRange(range: TimeRange): void {
	viewStore.set((view) => ({ ...view, range, data: getSourceData() }));
}

// Seeking outside the range pans it to center the cursor, keeping the zoom. Playback moving the cursor past it doesn't.
let shownSeekRevision = getTimeline().seekRevision;
subscribeTimeline(() => {
	const { time, seekRevision } = getTimeline();
	if (seekRevision === shownSeekRevision) {
		return;
	}
	shownSeekRevision = seekRevision;
	const view = getViewRange();
	const source = getTimeRange();
	if (time !== undefined && view !== undefined && source !== undefined && (time < view.start || time > view.end)) {
		const width = view.end - view.start;
		setRange(clampRange(time - width / 2, time + width / 2, source));
	}
});

/** Keep the zoom when the time base changes, centering a log's view on the cursor at the handoff. Call before switching. */
export function keepViewWidth(): void {
	const view = getViewRange();
	if (view !== undefined) {
		const width = view.end - view.start;
		const { time } = getTimeline();
		viewStore.set({
			range: undefined,
			data: undefined,
			liveWidth: width,
			logRange: time === undefined ? view : { start: time - width / 2, end: time + width / 2 },
		});
	}
}

/** Show all of the next log, ex. a log that was just opened */
export function showWholeSource(): void {
	viewStore.set((view) => ({ ...view, range: undefined, data: undefined, logRange: undefined }));
}

/** Show the time range graphs start with again, the whole log or the newest 30 s of a live source */
export function resetView(): void {
	viewStore.set((view) => ({
		...view,
		range: undefined,
		data: undefined,
		liveWidth: defaultLiveWidth,
		logRange: undefined,
	}));
}

/** Hold the last live window still when pausing, unless a seek already moved outside it. */
export function holdLiveWindow(): void {
	const source = getTimeRange();
	const { time } = getTimeline();
	if (source && time !== undefined) {
		const last = clampRange(source.end - viewStore.get().liveWidth, source.end, source);
		if (time >= last.start && time <= last.end) {
			setRange(last);
		}
	}
}

/** Center a fixed window on the cursor, or keep it against the latest samples while following. */
export function setTimeWindow(width: number): void {
	const source = getTimeRange();
	const { time, live, playback } = getTimeline();
	if (!source || time === undefined || !Number.isFinite(width) || width < minWidth) {
		return;
	}
	// Remember the requested width even when the live session is younger than the window.
	const range = live && playback === 'following' ? undefined : clampRange(time - width / 2, time + width / 2, source);
	viewStore.set((view) => ({ ...view, data: getSourceData(), range, liveWidth: live ? width : view.liveWidth }));
}

/** Zoom the time range by `factor` (below 1 zooms in) around `anchor`, a time in the range */
export function zoomTime(anchor: number, factor: number, view = getViewRange()): void {
	const source = getTimeRange();
	if (view === undefined || source === undefined) {
		return;
	}

	const width = Math.min(Math.max((view.end - view.start) * factor, minWidth), source.end - source.start);
	const { live, playback } = getTimeline();
	if (live && playback === 'following') {
		// The newest data stays at the right edge
		viewStore.set((current) => ({ ...current, liveWidth: width }));
		return;
	}
	const start = anchor - ((anchor - view.start) / (view.end - view.start)) * width;
	setRange(clampRange(start, start + width, source));
}

/** Move the time range by `offset` (µs) from `from`, the range when panning started. Panning back stops following. */
export function panTime(from: TimeRange, offset: number): void {
	const source = getTimeRange();
	if (source === undefined) {
		return;
	}
	if (offset < 0) {
		stopFollowing();
	}
	setRange(clampRange(from.start + offset, from.end + offset, source));
}

/** Calls `listener` when the user changes the view, ex. by zooming or panning */
export function subscribeView(listener: () => void): () => void {
	const { unsubscribe } = viewStore.subscribe(() => listener());
	return unsubscribe;
}

function subscribeViewRange(listener: () => void): () => void {
	const unsubscribeView = subscribeView(listener);
	const unsubscribeData = subscribeData(listener);
	const unsubscribeTimeline = subscribeTimeline(listener);
	return () => {
		unsubscribeView();
		unsubscribeData();
		unsubscribeTimeline();
	};
}

// React compares snapshots by identity, while getViewRange() computes a fresh range on every read.
let viewSnapshot: TimeRange | undefined;

function getViewSnapshot(): TimeRange | undefined {
	const view = getViewRange();
	if (view?.start !== viewSnapshot?.start || view?.end !== viewSnapshot?.end) {
		viewSnapshot = view;
	}
	return viewSnapshot;
}

/** How many graphs are shown, the timeline bar marks their time range while there are any */
const shownGraphsStore = createAtom(0);

export function useGraphShown(): void {
	useEffect(() => {
		shownGraphsStore.set((count) => count + 1);
		return () => shownGraphsStore.set((count) => count - 1);
	}, []);
}

/** The time range graphs show, `undefined` without any graphs or when they show the whole source */
export function useZoomedRange(): TimeRange | undefined {
	const shown = useSelector(shownGraphsStore, (count) => count > 0);
	const view = useViewRange();
	const source = useTimeRange();
	return shown && view && source && (view.start > source.start || view.end < source.end) ? view : undefined;
}

/** The time range graphs show, re-rendering when it changes, including as it follows live data */
export function useViewRange(): TimeRange | undefined {
	return useSyncExternalStore(subscribeViewRange, getViewSnapshot);
}

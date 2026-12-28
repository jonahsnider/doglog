import {
	getGaps,
	getSourceData,
	getTimeRange,
	subscribeData,
	type SourcesRange,
	type TimeRange,
} from '@/data/data-store';
import { getSource, subscribeSource, type Source } from '@/data/source-store';
import { getViewRange, holdLiveWindow, subscribeView } from '@/widgets/graph/view';
import { settingsStore } from '@/settings';
import { alertDrawOrder, getAlertSpans, getCompressedSpans, getModePeriods } from '@/timeline/events';
import { modeLabels } from '@/timeline/colors';
import { createTimeScale } from '@/timeline/scale';
import { getActiveShifts, getSourceYear } from '@/timeline/shifts';
import {
	formatTime,
	getTimeline,
	goLive,
	playbackSpeeds,
	seek,
	setSpeed,
	subscribeTimeline,
	togglePlayback,
} from '@/timeline/timeline';

function playbackTrack(source: Source, range: SourcesRange) {
	const { timelineAlerts, timelineShifts, timelineCompress } = settingsStore.get();
	const periods = getModePeriods(range);
	const gaps = getGaps();
	const compressed = timelineCompress ? getCompressedSpans(periods, gaps, range) : [];
	const shifts = timelineShifts ? getActiveShifts(periods, getSourceYear(source)) : [];
	const alerts = timelineAlerts ? getAlertSpans(getSourceData().snapshot.list, range) : [];
	const scale = createTimeScale(range.start, range.end - range.start, compressed);

	const { toPercent } = scale;
	const mark = ({ start, end }: TimeRange, kind: string) => ({
		start: toPercent(start),
		end: toPercent(end),
		kind,
	});
	return {
		scale,
		preview(time: number) {
			const active = (span: TimeRange) => span.start <= time && time <= span.end;
			const gap = gaps.find((span) => span.start < time && time < span.end);
			const period = periods.findLast((span) => active(span));
			const shift = shifts.findLast((span) => active(span));
			const items = [];
			function item(span: TimeRange, kind: string, label: string) {
				const length = formatTime(span.end, span.start);
				return {
					kind,
					label,
					range: `${formatTime(span.start, range.origin)} – ${formatTime(span.end, range.origin)}`,
					progress: span.end - span.start >= 2_000_000 ? `${formatTime(time, span.start)} / ${length}` : length,
				};
			}
			if (gap || period) {
				const mode = period && !gap ? period.mode : 'gap';
				const name = mode === 'gap' ? 'Disconnected' : modeLabels[mode];
				items.push(item(gap ?? period!, mode, compressed.some((span) => active(span)) ? `${name} (skipped)` : name));
			}
			if (shift) {
				items.push(item(shift, 'shift', `Hub active (${shift.name.toLowerCase()})`));
			}
			const current = alerts.filter((span) => active(span));
			for (const alert of current.slice(0, 3)) {
				items.push(item(alert, alert.level, alert.text));
			}
			return { elapsed: formatTime(time, range.origin), items, more: Math.max(0, current.length - 3) };
		},
		track: {
			duration: formatTime(range.end, range.origin),
			speeds: playbackSpeeds,
			hasModes: periods.length > 0,
			marks: [
				...periods.filter((period) => period.mode !== 'disabled').map((period) => mark(period, period.mode)),
				...gaps.map((gap) => mark(gap, 'gap')),
				...compressed.map((span) => mark(span, 'compressed')),
				...alerts.toSorted(alertDrawOrder).map((alert) => mark(alert, alert.level)),
				...shifts.map((shift) => mark(shift, 'shift')),
			],
		},
	};
}

/** Widgets keep their own animation clock. The native controls only need occasional cursor updates. */
export function playbackControls() {
	let unsubscribe: (() => void) | undefined;
	let timeline: ReturnType<typeof playbackTrack> | undefined;
	return {
		goLive,
		togglePlayback() {
			const current = getTimeline();
			const range = getTimeRange();
			if (
				getSource()?.status === 'disconnected' &&
				current.playback !== 'playing' &&
				range &&
				current.time === range.end
			) {
				seek(range.start);
			}
			togglePlayback();
		},
		setSpeed,
		seekPercent(percent: number) {
			if (!timeline) {
				return undefined;
			}
			const time = timeline.scale.toTime(percent);
			seek(time);
			return timeline.preview(time);
		},
		pausePlayback() {
			if (getTimeline().playback === 'playing') {
				togglePlayback();
			}
		},
		watchPlayback(send: (state: object) => void) {
			unsubscribe?.();
			timeline = undefined;
			let scaledRange: SourcesRange | undefined;
			let lastSent = -Infinity;
			let previous = getTimeline();
			let previousStatus = getSource()?.status;
			let previousView: TimeRange | undefined;
			let timer: number | undefined;
			const update = () => {
				const current = getTimeline();
				const { time, playback, speed, seekRevision } = current;
				const range = getTimeRange();
				const source = getSource();
				const view = getViewRange();
				if (
					time === undefined ||
					!range ||
					!source ||
					(current === previous &&
						range === scaledRange &&
						source.status === previousStatus &&
						view?.start === previousView?.start &&
						view?.end === previousView?.end)
				) {
					return;
				}
				const now = performance.now();
				if (
					source.status === previousStatus &&
					previous.playback === playback &&
					previous.speed === speed &&
					previous.seekRevision === seekRevision &&
					(playback !== 'paused' || time === previous.time) &&
					now - lastSent < 125
				) {
					timer ??= window.setTimeout(
						() => {
							timer = undefined;
							update();
						},
						Math.ceil(125 - (now - lastSent)),
					);
					return;
				}
				window.clearTimeout(timer);
				timer = undefined;
				lastSent = now;
				previous = current;
				previousStatus = source.status;
				previousView = view;
				let track: ReturnType<typeof playbackTrack>['track'] | undefined;
				if (!timeline || scaledRange !== range) {
					timeline = playbackTrack(source, range);
					track = timeline.track;
					scaledRange = range;
				}
				const zoom = view !== undefined && (view.start > range.start || view.end < range.end);
				send({
					...track,
					viewStart: zoom ? timeline.scale.toPercent(view.start) : 0,
					viewEnd: zoom ? timeline.scale.toPercent(view.end) : 100,
					percent: timeline.scale.toPercent(time),
					elapsed: formatTime(time, range.origin),
					speed,
					playing: playback === 'playing' || (playback === 'following' && source.status !== 'disconnected'),
					live: source.type === 'live' && (source.status === 'connected' || source.status === 'no-robot-code'),
					following: playback === 'following',
				});
			};
			const stopTimeline = subscribeTimeline(() => {
				const current = getTimeline();
				if (previous.playback === 'following' && current.live && current.playback === 'paused') {
					holdLiveWindow();
				}
				update();
			});
			// New samples extend the range even while the cursor is paused.
			const stopData = subscribeData(update);
			const stopView = subscribeView(update);
			// A connection can drop or recover without moving the cursor or adding a sample.
			const stopSource = subscribeSource(update);
			unsubscribe = () => {
				window.clearTimeout(timer);
				stopTimeline();
				stopData();
				stopView();
				stopSource();
			};
			update();
			return unsubscribe;
		},
	};
}

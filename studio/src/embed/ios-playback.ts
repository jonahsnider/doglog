import {
	getGaps,
	getSourceData,
	getTimeRange,
	subscribeData,
	type SourcesRange,
	type TimeRange,
} from '@/data/data-store';
import { getSource, sourcesStore, subscribeSource, visibleSources, type Source } from '@/data/source-store';
import { getViewRange, holdLiveWindow, subscribeView } from '@/widgets/graph/view';
import { settingsStore } from '@/settings';
import { alertDrawOrder, getAlertSpans, getCompressedSpans, getModePeriods } from '@/timeline/events';
import { modeLabels } from '@/timeline/colors';
import { sourceLabels } from '@/sidebar/source-labels';
import { parseTime } from '@/timeline/parse-time';
import { createTimeScale, shownDuration } from '@/timeline/scale';
import { getActiveShifts, getSourceYear } from '@/timeline/shifts';
import { maxListedAlerts, minProgressDuration } from '@/timeline/timeline-tooltip';
import {
	formatRoughDuration,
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
	const unread = source.type === 'log' ? source.unread : undefined;
	const scale = createTimeScale(range.start, shownDuration(range, getTimeline().live, unread), compressed);

	const { toPercent } = scale;
	const dataEnd = toPercent(range.end);
	const mark = ({ start, end }: TimeRange, kind: string) => ({
		start: toPercent(start),
		end: toPercent(end),
		kind,
	});
	return {
		scale,
		/** The time at a spot on the track. A section's start is exact, since its percent is rounded on the way here. */
		timeAt(percent: number) {
			const start = periods.find((period) => Math.abs(toPercent(period.start) - percent) < 0.001)?.start;
			return start ?? scale.toTime(percent);
		},
		/** What was happening at `time`, with alerts up to `slop` percent of the track away so short ones are easy to touch */
		preview(time: number, slop: number) {
			const visible = visibleSources(sourcesStore.get());
			const heading = {
				elapsed: formatTime(Math.min(time, range.end), range.start),
				source: visible.length > 1 ? sourceLabels(visible[0]).name : null,
			};
			if (unread && time > range.end) {
				const after = formatTime(unread.after + range.origin, range.start);
				return {
					...heading,
					items: [
						{
							kind: 'unread',
							label: 'Couldn’t be read',
							range: `The last ${unread.percent}% of the file, after ${after}`,
							progress: `estimated ${formatRoughDuration(unread.duration)}`,
						},
					],
					more: 0,
				};
			}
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
					range: `${formatTime(span.start, range.start)} – ${formatTime(span.end, range.start)}`,
					progress:
						span.end - span.start >= minProgressDuration
							? `${formatTime(Math.min(Math.max(time, span.start), span.end), span.start)} / ${length}`
							: length,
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
			const from = scale.toTime(toPercent(time) - slop);
			const to = scale.toTime(toPercent(time) + slop);
			const current = alerts.filter((span) => span.start <= to && from <= span.end);
			for (const alert of current.slice(0, maxListedAlerts)) {
				items.push(item(alert, alert.level, alert.text));
			}
			return { ...heading, items, more: Math.max(0, current.length - maxListedAlerts) };
		},
		track: {
			duration: formatTime(range.end, range.start),
			end: dataEnd,
			// Where a drag snaps to
			sections: periods.map((period) => toPercent(period.start)),
			speeds: playbackSpeeds,
			hasModes: periods.length > 0,
			marks: [
				...periods.filter((period) => period.mode !== 'disabled').map((period) => mark(period, period.mode)),
				...gaps.map((gap) => mark(gap, 'gap')),
				...compressed.map((span) => mark(span, 'compressed')),
				...alerts.toSorted(alertDrawOrder).map((alert) => mark(alert, alert.level)),
				...shifts.map((shift) => mark(shift, 'shift')),
				...(unread ? [{ start: dataEnd, end: 100, kind: 'unread' }] : []),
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
		togglePlayback,
		setSpeed,
		seekPercent(percent: number, slop = 0) {
			const range = getTimeRange();
			if (!timeline || !range) {
				return undefined;
			}
			const target = timeline.timeAt(percent);
			// The track past the newest live sample has no time yet
			const time = getTimeline().live ? Math.min(target, range.end) : target;
			seek(time);
			return timeline.preview(time, slop);
		},
		/** Go to a time typed like the timeline shows it. Returns a message if it isn't one. */
		goToTime(text: string) {
			const range = getTimeRange();
			const time = range && parseTime(text, range.start);
			if (time === undefined) {
				return 'Enter a time, ex. 1:05.50';
			}
			seek(time);
			return null;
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
			let previousSource = getSource();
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
						source === previousSource &&
						view?.start === previousView?.start &&
						view?.end === previousView?.end)
				) {
					return;
				}
				const now = performance.now();
				if (
					source === previousSource &&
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
				previousView = view;
				let track: ReturnType<typeof playbackTrack>['track'] | undefined;
				if (!timeline || scaledRange !== range || source !== previousSource) {
					timeline = playbackTrack(source, range);
					track = timeline.track;
					scaledRange = range;
				}
				previousSource = source;
				const zoom = view !== undefined && (view.start > range.start || view.end < range.end);
				send({
					...track,
					viewStart: zoom ? timeline.scale.toPercent(view.start) : 0,
					viewEnd: zoom ? timeline.scale.toPercent(view.end) : 100,
					percent: timeline.scale.toPercent(time),
					elapsed: formatTime(time, range.start),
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

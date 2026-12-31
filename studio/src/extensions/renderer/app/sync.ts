// Keeps the timeline, graph view, and hovered time in an extension's frame in step with Studio's. Changes show here right
// away, and Studio answers each one with the last it applied, so older times it already sent can't undo them.
import { getHoverTime, setHoverTime, subscribeHover } from '@/timeline/hover';
import { getTimeline, mirrorTimeline, subscribeTimeline } from '@/timeline/timeline';
import { getViewRange, setViewRange, subscribeView } from '@/widgets/graph/view';
import type { LocalTimes } from '../../../../../packages/extension-sdk/src/renderer';
import { seconds, timestamp } from './times';
import type { MirroredTimeline, RendererUpdate, ScopeRequest } from '../protocol';

const paused: MirroredTimeline = { time: undefined, playback: 'paused', speed: 1, playbackRate: 1, live: false };

export function createSync(send: (request: ScopeRequest) => void, ownTime: boolean, ownView: boolean) {
	let sequence = 0;
	let applying = false;
	let disposed = false;
	let local: LocalTimes = {};
	let latest: RendererUpdate['cursor'];
	let shown = getTimeline();

	/** Run `change` without sending it back as the user's */
	function apply(change: () => void): void {
		applying = true;
		change();
		applying = false;
		shown = getTimeline();
	}

	/** Show the widget's own times, which move with the start of the timeline */
	function showLocal(): void {
		// The next scope that uses these stores has its own times
		if (disposed) {
			return;
		}
		apply(() => {
			if (ownTime) {
				const time = local.time === undefined ? undefined : timestamp(local.time);
				if (getTimeline().time !== time) {
					mirrorTimeline({ ...paused, time });
				}
			}
			if (ownView && local.visibleRange) {
				const range = { start: timestamp(local.visibleRange.start), end: timestamp(local.visibleRange.end) };
				const view = getViewRange();
				if (range.end > range.start && (view?.start !== range.start || view.end !== range.end)) {
					setViewRange(range);
				}
			}
		});
	}

	const unsubscribes = [
		subscribeTimeline(() => {
			const before = shown;
			const next = getTimeline();
			shown = next;
			if (applying) {
				return;
			}
			const { time } = next;
			const seeked = next.seekRevision !== before.seekRevision;
			if (ownTime) {
				if (seeked && time !== undefined && time !== before.time) {
					local.onTimeChange?.(seconds(time));
					// The extension's time decides what's shown, once it's had a chance to change it
					setTimeout(showLocal);
				}
			} else if (seeked && time !== undefined) {
				send({ type: 'seek', time, sequence: ++sequence });
			} else if (next.playback !== before.playback) {
				send({ type: 'playback', playback: next.playback, sequence: ++sequence });
			}
		}),
		subscribeView(() => {
			const range = getViewRange();
			if (applying || !range) {
				return;
			}
			if (ownView) {
				local.onVisibleRangeChange?.({ start: seconds(range.start), end: seconds(range.end) });
				setTimeout(showLocal);
			} else {
				send({ type: 'view', range, sequence: ++sequence });
			}
		}),
		subscribeHover(() => {
			if (!applying) {
				send({ type: 'hover', time: getHoverTime(), sequence: ++sequence });
			}
		}),
	];

	return {
		apply,
		/** Show Studio's times, call after the data they're in */
		receive(cursor: RendererUpdate['cursor']): void {
			latest = cursor ?? latest;
			if (latest && latest.ack >= sequence) {
				const { timeline, view, hover } = latest;
				apply(() => {
					if (!ownTime) {
						// Graphs show the newest data while following it, so one with its own range only sees the cursor move
						const following = ownView && timeline.playback === 'following';
						mirrorTimeline(following ? { ...timeline, playback: 'playing' } : timeline);
					}
					if (!ownView && view) {
						const current = getViewRange();
						if (current?.start !== view.start || current.end !== view.end) {
							setViewRange(view);
						}
					}
					setHoverTime(hover);
				});
			}
			showLocal();
		},
		setLocal(times: LocalTimes): void {
			local = times;
			showLocal();
		},
		dispose(): void {
			disposed = true;
			for (const unsubscribe of unsubscribes) {
				unsubscribe();
			}
		},
	};
}

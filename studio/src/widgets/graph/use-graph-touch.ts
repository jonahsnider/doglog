import { type RefObject, type TouchEvent, useEffect, useRef } from 'react';
import { getTimeline, seek, subscribeTimeline, togglePlayback } from '@/timeline/timeline';
import { getViewRange, zoomTime } from './view';
import type { TimeRange } from '@/data/data-store';

type Gesture =
	| { kind: 'press' | 'scrub'; x: number }
	| { kind: 'pinch'; distance: number; anchor: number; view: TimeRange };

function distance(touches: TouchEvent['touches']) {
	const [a, b] = [touches[0]!, touches[1]!];
	return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
}

/** Scrub and pinch inside the renderer so neither gesture waits for the native playback controls. */
export function useGraphTouch(
	area: RefObject<HTMLDivElement | null>,
	pinned: boolean,
	setPinned: (value: boolean) => void,
) {
	const gesture = useRef<Gesture>(undefined);
	useEffect(() => {
		if (import.meta.env.VITE_DOGLOG_IOS_RENDERER !== '1') {
			return undefined;
		}
		let playing = getTimeline().playback === 'playing';
		return subscribeTimeline(() => {
			const next = getTimeline().playback === 'playing';
			if (next && !playing) {
				setPinned(true);
			}
			playing = next;
		});
	}, [setPinned]);

	const scrub = (x: number) => {
		const rect = area.current?.getBoundingClientRect();
		if (!rect || rect.width === 0) {
			return;
		}
		if (getTimeline().playback === 'playing') {
			togglePlayback();
		}
		const view = getViewRange();
		if (!view) {
			return;
		}
		const fraction = Math.max(0, Math.min(1, (x - rect.left) / rect.width));
		seek(view.start + fraction * (view.end - view.start));
		setPinned(true);
	};

	return {
		onTouchStart(event: TouchEvent) {
			const rect = area.current?.getBoundingClientRect();
			const view = getViewRange();
			if (
				!rect ||
				!view ||
				!(event.target instanceof Element) ||
				!event.currentTarget.contains(event.target) ||
				event.target.closest('[data-graph-label]')
			) {
				return;
			}
			const touches = event.touches;
			const x = touches[0]!.clientX;
			if (touches.length === 1) {
				gesture.current = { kind: 'press', x };
			} else if (touches.length === 2) {
				const middle = (x + touches[1]!.clientX) / 2;
				const fraction = Math.max(0, Math.min(1, (middle - rect.left) / rect.width));
				gesture.current = {
					kind: 'pinch',
					view,
					anchor: view.start + fraction * (view.end - view.start),
					distance: distance(touches),
				};
			}
		},
		onTouchMove({ touches }: TouchEvent) {
			const current = gesture.current;
			if (!current) {
				return;
			}
			if (current.kind === 'pinch') {
				if (touches.length === 2) {
					zoomTime(current.anchor, current.distance / Math.max(1, distance(touches)), current.view);
				}
				return;
			}
			const x = touches[0]!.clientX;
			if (current.kind === 'scrub' || Math.abs(x - current.x) > 3) {
				current.kind = 'scrub';
				scrub(x);
			}
		},
		onTouchEnd({ changedTouches }: TouchEvent) {
			const current = gesture.current;
			gesture.current = undefined;
			if (current?.kind === 'press' && pinned) {
				setPinned(false);
			} else if (current && current.kind !== 'pinch') {
				scrub(changedTouches[0]!.clientX);
			}
		},
		onTouchCancel() {
			gesture.current = undefined;
		},
	};
}

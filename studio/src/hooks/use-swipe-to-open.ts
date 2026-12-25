import { type PanGestureEvent, usePanGesture } from '@astryxdesign/core/hooks';
import { type PointerEvent as ReactPointerEvent, useLayoutEffect, useRef, useState } from 'react';

export function atScreenEdge(x: number): boolean {
	return x < 20 || x > window.innerWidth - 20;
}

const controls = 'a, button, input, label, select, textarea, [contenteditable], [role="button"], [role="tablist"]';

/** Keep the press location because pan events omit the starting point. */
export function useOpeningPan(onPan?: (event: PanGestureEvent, startX: number) => void, onTap?: () => void) {
	const [element, setElement] = useState<Element | null>(null);
	const enabled = onPan !== undefined;
	const tappable = onTap !== undefined;
	const start = useRef<{ x: number; y: number; touch: boolean } | undefined>(undefined);
	const active = useRef<typeof onPan>(undefined);
	useLayoutEffect(() => {
		if (!element || (!enabled && !tappable)) {
			return undefined;
		}
		// The pane tabs are portaled into the header. Observe presses on the actual DOM surface.
		const down = (event: Event) => {
			if (!(event instanceof PointerEvent) || !event.isPrimary) {
				return;
			}
			start.current =
				event.pointerType !== 'mouse' && event.target instanceof Element && !event.target.closest(controls)
					? { x: event.clientX, y: event.clientY, touch: event.pointerType === 'touch' }
					: undefined;
		};
		element.addEventListener('pointerdown', down, true);
		return () => {
			element.removeEventListener('pointerdown', down, true);
			// Replacing the surface detaches the pan without a final event.
			active.current?.({ state: 'cancelled', translation: { x: 0, y: 0 }, velocity: { x: 0, y: 0 } }, 0);
			active.current = undefined;
			start.current = undefined;
		};
	}, [element, enabled, tappable]);
	usePanGesture(
		{ current: enabled ? element : null },
		{
			axis: 'x',
			onPan(event) {
				const press = start.current;
				if (event.state === 'began' && press?.touch === true && !atScreenEdge(press.x)) {
					active.current = onPan;
				}
				active.current?.(event, press?.x ?? 0);
				if (event.state === 'ended' || event.state === 'cancelled') {
					active.current = undefined;
				}
			},
		},
	);
	return {
		'data-sidebar-swipe': onPan ? '' : undefined,
		ref: enabled || tappable ? setElement : undefined,
		onPointerUp(event: ReactPointerEvent) {
			const press = start.current;
			if (press && event.isPrimary && Math.hypot(event.clientX - press.x, event.clientY - press.y) < 10) {
				onTap?.();
			}
		},
	};
}

/** A docked rail peeks or expands in place on release. */
export function useSwipeToOpen(onSwipe?: (dx: number) => void, onTap?: () => void) {
	return useOpeningPan(
		onSwipe &&
			(({ state, translation }) => {
				// The pan excludes the first 10 px of the rail's 48 px swipe.
				if (state === 'ended' && Math.abs(translation.x) >= 38) {
					onSwipe(translation.x);
				}
			}),
		onTap,
	);
}

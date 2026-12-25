import { type PanGestureEvent, usePanGesture } from '@astryxdesign/core/hooks';
import { type PointerEvent, useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { atScreenEdge, useOpeningPan } from '@/hooks/use-swipe-to-open';

type Side = 'start' | 'end';
type Options = {
	side: Side;
	panel?: string;
	canOpen?: boolean;
	onOpenChange: (open: boolean) => void;
};

const flickSpeed = 1008;
type Drag = (event: PanGestureEvent) => void;
// The header and pane surfaces are rendered separately from the two phone drawers.
const drawers: Partial<Record<Side, () => Drag | undefined>> = {};

export function useDrawerSwipeArea(area: 'header' | 'start' | 'both' | undefined) {
	const drag = useRef<Drag | undefined>(undefined);
	const decided = useRef(false);
	return useOpeningPan(
		area &&
			((event, startX) => {
				if (event.state === 'began') {
					decided.current = false;
				}
				if (!decided.current && event.translation.x !== 0 && (event.state === 'began' || event.state === 'changed')) {
					decided.current = true;
					const side = event.translation.x > 0 ? 'start' : 'end';
					const allowed = area === 'header' ? (startX < window.innerWidth / 2 ? 'start' : 'end') : area;
					if (allowed === 'both' || side === allowed) {
						drag.current = drawers[side]?.();
					}
				}
				drag.current?.(event);
				if (event.state === 'ended' || event.state === 'cancelled') {
					drag.current = undefined;
				}
			}),
	);
}

export function useDrawerSwipe(options: Options) {
	const { side, canOpen = false, panel, onOpenChange } = options;
	const ref = useRef<HTMLDialogElement>(null);
	const closing = useRef<Drag | undefined>(undefined);
	const touch = useRef(false);
	useEffect(() => {
		if (!canOpen) {
			return undefined;
		}
		drawers[side] = () => begin(ref.current, { side, panel, onOpenChange }, true);
		return () => {
			delete drawers[side];
		};
	}, [canOpen, side, panel, onOpenChange]);
	usePanGesture(ref, {
		axis: 'x',
		onPan(event) {
			if (event.state === 'began' && touch.current) {
				closing.current = begin(ref.current, options, false);
			}
			closing.current?.(event);
			if (event.state === 'ended' || event.state === 'cancelled') {
				closing.current = undefined;
			}
		},
	});
	return {
		ref,
		onPointerDownCapture(event: PointerEvent) {
			touch.current =
				event.isPrimary &&
				event.pointerType === 'touch' &&
				!atScreenEdge(event.clientX) &&
				event.target instanceof Element &&
				!event.target.closest('input, textarea, [contenteditable], [role="slider"], [aria-haspopup]');
		},
	};
}

function begin(
	dialog: HTMLDialogElement | null,
	{ side, panel, onOpenChange: change }: Options,
	opening: boolean,
): Drag | undefined {
	if (!dialog || dialog.open === opening) {
		return undefined;
	}
	// Mount the modal before measuring it for the first frame.
	if (opening) {
		flushSync(() => change(true));
	}
	const element = panel === undefined ? dialog : dialog.querySelector<HTMLElement>(panel);
	if (!element || !dialog.open) {
		return undefined;
	}
	const width = element.offsetWidth;
	const direction = side === 'start' ? 1 : -1;
	const sign = opening ? direction : -direction;
	element.style.transition = 'none';
	dialog.dataset['swiping'] = '';
	return ({ state, translation, velocity }) => {
		const travel = Math.min(width, Math.max(0, sign * translation.x));
		if (state === 'began' || state === 'changed') {
			const visible = opening ? travel : width - travel;
			element.style.transform = `translateX(${direction * (visible - width)}px)`;
			dialog.style.setProperty('--drawer-progress', String(visible / width));
			return;
		}
		element.style.transition = '';
		element.style.transform = '';
		dialog.style.removeProperty('--drawer-progress');
		delete dialog.dataset['swiping'];
		const speed = sign * velocity.x;
		const commit = state === 'ended' && (speed > flickSpeed || (travel > width / 2 && speed > -flickSpeed));
		if (opening !== commit && dialog.isConnected) {
			change(false);
		}
	};
}

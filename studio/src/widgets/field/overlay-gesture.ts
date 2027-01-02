import type { FieldPoint } from './geometry';
import type { FieldOverlayDrag } from '../../../../packages/extension-sdk/src/protocol';

type Pointer = Pick<PointerEvent, 'clientX' | 'clientY' | 'pointerId'>;
export type OverlayTarget = {
	click: (point: FieldPoint) => void;
	drag?: (phase: FieldOverlayDrag['phase'], point: FieldPoint) => void;
};

export function overlayGesture(start: Pointer, origin: FieldPoint, target: OverlayTarget) {
	const movedPastThreshold = (event: Pointer) =>
		Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > 3;
	let moved = false;
	let last = origin;
	return {
		pointerId: start.pointerId,
		draggable: Boolean(target.drag),
		move(event: Pointer, point: FieldPoint | undefined) {
			if (!moved) {
				if (!movedPastThreshold(event)) {
					return;
				}
				moved = true;
				target.drag?.('start', origin);
			}
			if (point) {
				last = point;
				target.drag?.('move', point);
			}
		},
		finish(event: Pointer, point: FieldPoint | undefined) {
			if (!moved && movedPastThreshold(event)) {
				this.move(event, point);
			}
			if (moved) {
				target.drag?.('end', point ?? last);
			} else {
				target.click(origin);
			}
		},
		cancel() {
			if (moved) {
				target.drag?.('cancel', last);
			}
		},
	};
}

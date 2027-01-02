import { expect, test, vi } from 'vite-plus/test';
import { overlayGesture, type OverlayTarget } from './overlay-gesture';

const down = { pointerId: 2, clientX: 100, clientY: 200 };
const away = { ...down, clientX: 130 };
const origin = { x: 1, y: 2 };
const point = { x: 1.5, y: 2 };

function draggable() {
	return { click: vi.fn<OverlayTarget['click']>(), drag: vi.fn<NonNullable<OverlayTarget['drag']>>() };
}

test('a small movement still clicks a draggable shape', () => {
	const target = draggable();
	const gesture = overlayGesture(down, origin, target);
	gesture.move({ ...down, clientX: 102 }, point);
	gesture.finish(down, origin);
	expect(target.click).toHaveBeenCalledWith(origin);
	expect(target.drag).not.toHaveBeenCalled();
});

test('a drag returning to the press position never clicks or seeks', () => {
	const target = draggable();
	const gesture = overlayGesture(down, origin, target);
	gesture.move(away, point);
	gesture.finish(down, origin);
	expect(target.click).not.toHaveBeenCalled();
	expect(target.drag.mock.calls).toEqual([
		['start', origin],
		['move', point],
		['end', origin],
	]);
});

test('capture loss cancels at the last field position', () => {
	const target = draggable();
	const gesture = overlayGesture(down, origin, target);
	gesture.move(away, point);
	gesture.move(away, undefined);
	gesture.cancel();
	expect(target.drag).toHaveBeenLastCalledWith('cancel', point);
	expect(target.click).not.toHaveBeenCalled();
});

test('a pan without a move sample does not add a waypoint', () => {
	const click = vi.fn<OverlayTarget['click']>();
	overlayGesture(down, origin, { click }).finish(away, point);
	expect(click).not.toHaveBeenCalled();
});

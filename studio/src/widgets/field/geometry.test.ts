import { expect, test } from 'vite-plus/test';
import { fieldLayout, resizeField, orientedField, wpilibCoordinates, xAxisAngle } from '@/widgets/field/geometry';

/** The 2026 field */
const size = { length: 16.541, width: 8.069 };

test('portrait orientations place the alliances at opposite ends without changing field coordinates', () => {
	const blueTop = orientedField('blue-top', size);
	const redTop = orientedField('red-top', size);
	expect(blueTop.bounds.width).toBeCloseTo(orientedField('blue-left', size).bounds.height);
	expect(blueTop.bounds.height).toBeCloseTo(orientedField('blue-left', size).bounds.width);

	// (2, 3) is 2 m from the blue wall and 3 m from the scoring-table side.
	for (const [field, svg] of [
		[blueTop, { x: 3, y: -14.541 }],
		[redTop, { x: 5.069, y: -2 }],
	] as const) {
		const drawn = field.toSvg({ x: 2, y: 3 });
		expect(drawn.x).toBeCloseTo(svg.x, 5);
		expect(drawn.y).toBeCloseTo(svg.y, 5);
		const picked = field.fromSvg(svg);
		expect(picked.x).toBeCloseTo(2, 5);
		expect(picked.y).toBeCloseTo(3, 5);
	}
});

test.each([
	['blue-left', 'blue-wall', 0],
	['red-left', 'blue-wall', Math.PI],
	// Blue at the top puts the blue wall's +X pointing down
	['blue-top', 'blue-wall', -Math.PI / 2],
	['red-top', 'blue-wall', Math.PI / 2],
	// Center coordinates' +X points toward blue, which is on the right with red on the left
	['red-left', 'center', 0],
	['blue-top', 'center', Math.PI / 2],
] as const)(
	'%s orientation with %s coordinates draws +X at %f radians on screen',
	(orientation, coordinates, angle) => {
		const actual = xAxisAngle(orientedField(orientation, size), coordinates);
		expect(Math.cos(actual)).toBeCloseTo(Math.cos(angle), 5);
		expect(Math.sin(actual)).toBeCloseTo(Math.sin(angle), 5);
	},
);

test('WPILib uses center coordinates from 2027 beta onward', () => {
	expect(wpilibCoordinates(undefined)).toBe('blue-wall');
	expect(wpilibCoordinates('2026.2.1')).toBe('blue-wall');
	// The alphas were released before the change
	expect(wpilibCoordinates('2027.0.0-alpha-8')).toBe('blue-wall');
	expect(wpilibCoordinates('2027.0.0-beta-1')).toBe('center');
	expect(wpilibCoordinates('2027.1.2')).toBe('center');
	expect(wpilibCoordinates('2028.0.0-alpha-1')).toBe('center');
});

test.each([
	// Beside a narrow legend, the field is centered on the widget
	[
		{ width: 400, height: 100, legendWidth: 60, legendHeight: 60, bottomInset: 0 },
		{ left: 108, top: 8 },
	],
	// A wider legend pushes it right only as far as the legend needs
	[
		{ width: 400, height: 100, legendWidth: 150, legendHeight: 60, bottomInset: 0 },
		{ left: 150, top: 8 },
	],
	// In a tall box, the field fits bigger under the legend, centered in the space below it
	[
		{ width: 200, height: 300, legendWidth: 120, legendHeight: 40, bottomInset: 0 },
		{ left: 8, top: 124 },
	],
	// Chips along the bottom take the extra height, so the field fits above them as it did without it
	[
		{ width: 400, height: 132, legendWidth: 60, legendHeight: 60, bottomInset: 32 },
		{ left: 108, top: 8 },
	],
])('field layout in %o puts the unzoomed field at %o and fills the box', (box, expected) => {
	const bounds = { x: -1, y: -11, width: 20, height: 10 };
	const { view } = fieldLayout(bounds, box);
	const pixelsPerUnit = box.width / view.width;
	expect((bounds.x - view.x) * pixelsPerUnit).toBeCloseTo(expected.left);
	expect((bounds.y - view.y) * pixelsPerUnit).toBeCloseTo(expected.top);
	expect(view.height * pixelsPerUnit).toBeCloseTo(box.height);
});

test('a moving divider scales the field throughout a split, even before the pane limits its width', () => {
	const bounds = { x: 0, y: 0, width: 20, height: 10 };
	const from = { width: 800, height: 216, legendWidth: 0, legendHeight: 0, bottomInset: 8 };
	const box = resizeField(bounds, from, { ...from, width: 500 }, 'width', 200);
	const view = box.framing!.view;
	// Halfway between a height-limited 400px field and a width-limited 184px field.
	expect((bounds.width * box.width) / view.width).toBeCloseTo(292);
	expect(view.width / view.height).toBeCloseTo(box.width / box.height);
	expect(resizeField(bounds, box, { ...from, width: 200 }, 'width', 200).framing).toBeUndefined();
});

test('wrapping the readout without moving the divider keeps the current field framing', () => {
	const bounds = { x: 0, y: 0, width: 20, height: 10 };
	const from = { width: 800, height: 400, legendWidth: 200, legendHeight: 40, bottomInset: 40 };
	const halfway = resizeField(bounds, from, { ...from, height: 300 }, 'height', 200);
	const wrapped = resizeField(bounds, halfway, { ...from, height: 300, bottomInset: 70 }, 'height', 200);
	expect(wrapped.framing!.view.x).toBeCloseTo(halfway.framing!.view.x);
	expect(wrapped.framing!.view.y).toBeCloseTo(halfway.framing!.view.y);
	expect(wrapped.framing!.view.width).toBeCloseTo(halfway.framing!.view.width);
});

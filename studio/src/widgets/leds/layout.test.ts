import { expect, test } from 'vite-plus/test';
import { ledGrid } from './layout';

test('a strip folded into thirds turns at alternating ends', () => {
	const { position, rows } = ledGrid(180, { columns: '60', serpentine: 'on' });
	expect(rows).toBe(3);
	expect([0, 59, 60, 119, 120, 179].map((index) => position(index))).toEqual([
		{ x: 0, y: 0 },
		{ x: 59, y: 0 },
		{ x: 59, y: 1 },
		{ x: 0, y: 1 },
		{ x: 0, y: 2 },
		{ x: 59, y: 2 },
	]);
});

test('a partial column starts at the correct end when wired from the lower right', () => {
	const { position } = ledGrid(7, { columns: '4', order: 'column', start: 'lower-right', serpentine: 'on' });
	expect(Array.from({ length: 7 }, (_, i) => position(i))).toEqual([
		{ x: 3, y: 1 },
		{ x: 3, y: 0 },
		{ x: 2, y: 0 },
		{ x: 2, y: 1 },
		{ x: 1, y: 1 },
		{ x: 1, y: 0 },
		{ x: 0, y: 0 },
	]);
});

test('parallel rows restart at the same edge', () => {
	const { position } = ledGrid(16, { columns: '8', start: 'upper-right', serpentine: 'off' });
	expect(position(0)).toEqual({ x: 7, y: 0 });
	expect(position(8)).toEqual({ x: 7, y: 1 });
});

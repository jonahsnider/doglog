import { expect, test } from 'vite-plus/test';
import { driverEye, fieldPoseMatrix, anchor, stationGrid } from '@/three/field-poses';
import { fieldSeason } from '@/widgets/field/seasons';

// Red's stations mirror blue's on 2024's mirrored field, and are turned a half turn on 2026's
test.each([
	['2024', 7.25, 7.25],
	['2026', 7.114, 0.955],
])('driver station 1 on the %s field', (year, blueY, redY) => {
	const season = fieldSeason(year);
	expect(driverEye({ alliance: 'blue', number: 1 }, season).y).toBeCloseTo(blueY, 1);
	expect(driverEye({ alliance: 'red', number: 1 }, season).y).toBeCloseTo(redY, 1);
});

test('2D game pieces rest on the carpet and connections meet their centers', () => {
	const pose = { translation: { x: 1, y: 2 }, rotation: { value: Math.PI / 2 } };
	const matrix = fieldPoseMatrix(pose, 'coral');
	expect(matrix.elements[1]).toBeCloseTo(1);
	expect(anchor(pose, 'coral').toArray()).toEqual([1, 2, 0.057]);
});

test('a logged game piece height is its center even at zero', () => {
	for (const z of [0, 1.2]) {
		expect(fieldPoseMatrix({ x: 2, y: 3, z }, 'fuel').elements[14]).toBe(z);
	}
});

test.each([
	['2026', 'blue-left', 2, 'b1 r3 b2 r2 b3 r1'],
	['2026', 'red-left', 2, 'r1 b3 r2 b2 r3 b1'],
	['2026', 'blue-top', 3, 'b3 b2 b1 r1 r2 r3'],
	['2026', 'red-top', 3, 'r3 r2 r1 b1 b2 b3'],
	['2024', 'blue-left', 2, 'b1 r1 b2 r2 b3 r3'],
])('station choices match the %s field viewed %s', (year, orientation, columns, order) => {
	const grid = stationGrid(fieldSeason(year), orientation);
	expect(grid.columns).toBe(columns);
	expect(grid.stations.map(({ alliance, number }) => `${alliance[0]}${number}`).join(' ')).toBe(order);
});

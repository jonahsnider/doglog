import { expect, test } from 'vite-plus/test';
import { fieldWaypoints } from './waypoints';

test('mirrored fields keep both speakers on the same side and put each source across the field', () => {
	const points = fieldWaypoints(2024);
	const blue = points.find((point) => point.name === 'Blue speaker opening')!;
	const red = points.find((point) => point.name === 'Red speaker opening')!;
	expect(red.y).toBe(blue.y);
	expect(red.x).toBeGreaterThan(16);
	expect(points.find((point) => point.name === 'Blue source')!.x).toBeGreaterThan(15);
});

test('reef letters follow the faces around each alliance and distinguish vertically stacked tips', () => {
	const points = fieldWaypoints(2025);
	const find = (name: string) => points.find((point) => point.name === name)!;
	for (const alliance of ['Blue', 'Red']) {
		for (const letter of 'ABCDEFGHIJKL') {
			const levels = [1, 2, 3, 4].map((level) => find(`${alliance} reef ${letter} (L${level})`));
			expect(levels[1]!.z).toBeGreaterThan(levels[0]!.z);
			expect(levels[2]!.z).toBeGreaterThan(levels[1]!.z);
			expect(levels[3]!.z).toBeGreaterThan(levels[2]!.z);
		}
	}
	expect(find('Blue reef A (L4)').y).toBeCloseTo(4.191);
	expect(find('Red reef A (L4)').y).toBeCloseTo(3.861);
	expect(find('Blue reef CD algae').y).toBeCloseTo(3.437);
	expect(find('Blue reef CD algae').z).toBeLessThan(find('Blue reef AB algae').z);
});

test('both alliances have lower cube shelves than adjacent cone tips', () => {
	const points = fieldWaypoints(2023);
	for (const alliance of ['Blue', 'Red']) {
		const cone = points.find((point) => point.name === `${alliance} grid column 1 (high cone)`)!;
		const cube = points.find((point) => point.name === `${alliance} grid column 2 (high cube)`)!;
		expect(cube.z).toBeLessThan(cone.z);
		expect(cube.y - cone.y).toBeCloseTo(0.559);
	}
});

test('rotating the field swaps trench sides and keeps the tower rungs stacked', () => {
	const points = fieldWaypoints(2026);
	const blue = points.find((point) => point.name === 'Blue trench (left)')!;
	const red = points.find((point) => point.name === 'Red trench (right)')!;
	expect(blue.y).toBeCloseTo(red.y);
	const rungs = points.filter((point) => point.name.startsWith('Red tower'));
	expect(new Set(rungs.map((point) => point.z)).size).toBe(3);
	expect(new Set(rungs.map((point) => point.x)).size).toBe(1);
	expect(new Set(rungs.map((point) => point.y)).size).toBe(1);
});

test('both 2023 starting rows have two cones between two cubes', () => {
	const points = fieldWaypoints(2023);
	for (const alliance of ['Blue', 'Red']) {
		const row = points.filter((p) => p.name.startsWith(`${alliance} staged`));
		expect(row.map((p) => p.name.split(' ')[2])).toEqual(['cube', 'cone', 'cone', 'cube']);
		expect(row[1]!.z).toBeGreaterThan(row[0]!.z);
	}
	expect(fieldWaypoints(2023, false).some((p) => p.name.includes('staged'))).toBe(false);
});

test('the 2024 centerline is shared and hiding notes leaves all truss feet selectable', () => {
	const notes = fieldWaypoints(2024).filter((p) => p.name.includes('note'));
	expect(notes).toHaveLength(11);
	const center = notes.filter((p) => p.x === 16.541 / 2);
	expect(new Set(center.map((p) => p.y)).size).toBe(5);
	const hidden = fieldWaypoints(2024, false);
	expect(hidden.some((p) => p.name.includes('note'))).toBe(false);
	const feet = hidden.filter((p) => p.name.includes('truss'));
	expect(feet).toHaveLength(6);
	expect(feet.every((p) => p.z === 0)).toBe(true);
});

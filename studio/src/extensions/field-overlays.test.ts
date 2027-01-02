import { expect, test } from 'vite-plus/test';
import { createFieldOverlays, fieldOverlays, fieldShape, frameAt } from './field-overlays';

const point = fieldShape.parse({ type: 'point', center: { x: 2, y: 3 } });
test('a seek selects the last frame at the cursor, including explicit clears', () => {
	const frames = [
		{ time: 1, shapes: [point] },
		{ time: 2, shapes: [point] },
		{ time: 2, shapes: [] },
	];
	expect(frameAt(frames, 0)).toEqual([]);
	expect(frameAt(frames, 2)).toEqual([]);
	expect(frameAt(frames, 1.5)).toEqual([point]);
	expect(frameAt(frames, 1)).toEqual([point]);
});
test('a producer replaces and removes only its own shapes', () => {
	const a = createFieldOverlays('team', () => {});
	const b = createFieldOverlays('team', () => {});
	try {
		a.set('Shots', [point]);
		b.set('Shots', [point]);
		a.set('Shots', []);
		expect(fieldOverlays.get()).toHaveLength(2);
		a.dispose();
		expect(fieldOverlays.get()).toMatchObject([{ key: 'team:Shots', shapes: [point] }]);
	} finally {
		a.dispose();
		b.dispose();
	}
});
test('waypoints keep their drag and seek settings across the extension boundary', () => {
	const waypoint = { ...point, id: 'first', draggable: true, seekTime: 2 };
	expect(fieldShape.parse(waypoint)).toEqual(waypoint);
	expect(fieldShape.safeParse({ ...waypoint, draggable: 'false' }).success).toBe(false);
});

test('GLB paths stay inside the package and geometry must be finite', () => {
	const model = { type: 'model', position: { x: 1, y: 2, z: 0.5 }, scale: 2 };
	expect(fieldShape.safeParse({ ...model, path: 'assets/piece.glb' }).success).toBe(true);
	for (const path of [
		'../piece.glb',
		'/piece.glb',
		'https://example.com/piece.glb',
		'assets/../piece.glb',
		'piece.obj',
	]) {
		expect(fieldShape.safeParse({ ...model, path }).success).toBe(false);
	}
	expect(fieldShape.safeParse({ type: 'point', center: { x: Number.NaN, y: 3 } }).success).toBe(false);
});

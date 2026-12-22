import { expect, test } from 'vite-plus/test';
import { bindingPoints, components, resolvePoint, snapTargets, visibleTargets } from './measurements';

const size = { length: 16, width: 8 };
const robot = { id: 'robot', name: '/Robot', role: undefined };

test('coordinate convention changes the signs of the horizontal components, not the height or distance', () => {
	const from = { x: 2, y: 5, z: 4 },
		to = { x: 2, y: 2, z: 0 };
	expect(components(from, to, 'blue-wall')).toMatchObject({ y: -3, z: -4, xy: 3, length: 5 });
	expect(components(from, to, 'center')).toMatchObject({ y: 3, z: -4, xy: 3, length: 5 });
	expect(components(from, { ...from, z: 1 }, 'center')).toMatchObject({ xy: 0, z: -3, length: 3 });
});

test('a pose tracks samples through gaps while array elements retain their original position', () => {
	const translation = { x: 1, y: 2, z: 3 };
	const point = bindingPoints(robot, { translation }, 'center', size)[0]!;
	const snapshot = bindingPoints(robot, [translation], 'center', size)[0]!;
	expect(point).toMatchObject({ x: 7, y: 2, z: 3 });
	expect(resolvePoint(point, new Map())).toBeUndefined();
	const moved = new Map([[robot.id, { x: 4, y: 4, z: 1 }]]);
	expect(resolvePoint(point, moved)).toEqual(moved.get(robot.id));
	expect(resolvePoint(snapshot, moved)).toMatchObject({ x: 7, y: 2, z: 3 });
});

test('snapping offers stacked heights and excludes a distinct nearby target', () => {
	const targets = [
		{ x: 42, y: 20, z: 0 },
		{ x: 32, y: 20, z: 1 },
		{ x: 32, y: 20, z: 2 },
	].map((point) => ({ point, screen: point }));
	expect(visibleTargets(targets)).toHaveLength(2);
	expect(snapTargets(targets, { x: 33, y: 20 }, 11).map((t) => t.point.z)).toEqual([1, 2]);
	expect(snapTargets(targets, { x: 80, y: 20 }, 11)).toEqual([]);
});

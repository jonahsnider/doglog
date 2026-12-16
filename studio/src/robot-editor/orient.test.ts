import { Box3, type Matrix4, Vector3 } from 'three';
import { expect, test } from 'vite-plus/test';
import { drivebaseCenter, orientation, orientationOf, transformOf } from '@/robot-editor/orient';

/** Where a rotation turns a direction, rounded since the rotations are between axes, and without -0 */
const turned = (rotation: Matrix4, ...direction: [number, number, number]) =>
	new Vector3(...direction)
		.applyMatrix4(rotation)
		.toArray()
		.map((value) => Math.round(value) + 0);

const box = (min: [number, number, number], max: [number, number, number]) =>
	new Box3(new Vector3(...min), new Vector3(...max));

test('turns a Z-up export whose front is -Y to face +X', () => {
	const rotation = orientation('+z', '-y');
	expect(turned(rotation, 0, -1, 0)).toEqual([1, 0, 0]);
	expect(turned(rotation, 0, 0, 1)).toEqual([0, 0, 1]);
	// The model's +X side ends up on the robot's left
	expect(turned(rotation, 1, 0, 0)).toEqual([0, 1, 0]);
	expect(transformOf(rotation)).toEqual({ yaw: 90 });
});

test('reads a Y-up export back from the mount it writes', () => {
	const mount = transformOf(orientation('+y', '+z'));
	expect(orientationOf(mount)).toEqual({ up: '+y', front: '+z' });
	expect(orientationOf({ yaw: 30 })).toBeUndefined();
});

test('centers on the wheels, not an intake that sticks out past the frame', () => {
	const wheels = [
		box([0.2, 0.2, 0], [0.3, 0.25, 0.1]),
		box([0.2, -0.25, 0], [0.3, -0.2, 0.1]),
		box([-0.3, 0.2, 0.002], [-0.2, 0.25, 0.1]),
		box([-0.3, -0.25, 0.002], [-0.2, -0.2, 0.1]),
	];
	const intake = box([0.3, -0.3, 0.05], [0.7, 0.3, 0.3]);
	expect(drivebaseCenter([...wheels, intake])).toEqual({ x: 0, y: 0, floor: 0 });
});

test('finds the floor of a model with more meshes than a function call can accept', () => {
	const raised = box([0, 0, 1], [1, 1, 2]);
	const boxes = Array.from({ length: 200_000 }, () => raised);
	boxes.push(box([1, 2, 0], [3, 4, 1]));
	expect(drivebaseCenter(boxes)).toEqual({ x: 2, y: 3, floor: 0 });
});

import { BoxGeometry, Mesh, PerspectiveCamera, Scene, Vector3 } from 'three';
import { expect, test } from 'vite-plus/test';
import { aim, followOrbit } from '@/three/field-framing';

test('following a turn keeps a panned robot in the same part of the view', () => {
	const position = new Vector3(3, 4, 0);
	const orbit = { target: new Vector3(5, 4, 1), azimuth: 0, elevation: 0.5, distance: 6 };
	const turned = followOrbit(orbit, position, position, Math.PI / 2);
	expect(turned.azimuth).toBeCloseTo(Math.PI / 2);
	expect(turned.target.distanceTo(new Vector3(3, 6, 1))).toBeLessThan(1e-6);
	expect(followOrbit(orbit, position, new Vector3(4, 4, 0), 0)).toEqual({ ...orbit, target: new Vector3(6, 4, 1) });
});

test('resuming an orbit through a wall keeps the focus until the view moves', () => {
	const field = { length: 16, width: 8, azimuth: 0, fov: 50 };
	const camera = new PerspectiveCamera();
	const scene = new Scene();
	const wall = new Mesh(new BoxGeometry(0.2, 2, 2));
	wall.position.set(11, 4, 1);
	scene.add(wall);
	scene.updateMatrixWorld();

	const focus = new Vector3(8, 4, 0);
	const target = new Vector3();
	camera.position.set(8, 0, 2);
	camera.lookAt(focus);
	const orbit = () => {
		camera.updateMatrixWorld();
		aim({ camera, scene }, target, field);
	};
	orbit();
	expect(target.distanceTo(focus)).toBeLessThan(1e-6);

	camera.position.set(12, 4, 2);
	camera.lookAt(target);
	orbit();
	expect(target.distanceTo(focus)).toBeLessThan(1e-6);

	// Pan along the wall, then start a new orbit.
	camera.position.y += 0.5;
	target.y += 0.5;
	orbit();
	expect(target.x).toBeCloseTo(11.1);
});

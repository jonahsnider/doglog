import { useBinding, useValue } from '@team581/doglog-studio-extension/widget';
import { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import * as THREE from 'three';

function Orientation() {
	const pose = useValue(useBinding('pose'));
	const canvas = useRef(null);
	const view = useRef(null);
	const q = pose?.rotation?.q;
	const ready = !!q;

	useEffect(() => {
		if (!ready) return;
		const renderer = new THREE.WebGLRenderer({ canvas: canvas.current, alpha: true, antialias: true });
		const scene = new THREE.Scene();
		const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 20);
		camera.up.set(0, 0, 1);
		camera.position.set(3, -4, 3);
		camera.lookAt(0, 0, 0);
		const chassis = new THREE.Mesh(new THREE.BoxGeometry(2, 1.6, 0.5), new THREE.MeshNormalMaterial());
		const front = new THREE.Mesh(
			new THREE.BoxGeometry(0.18, 1.6, 0.55),
			new THREE.MeshBasicMaterial({ color: 0xffbb33 }),
		);
		front.position.x = 1;
		chassis.add(front);
		scene.add(chassis);
		const draw = () => renderer.render(scene, camera);
		view.current = { chassis, draw };
		const resize = new ResizeObserver(([entry]) => {
			const { width, height } = entry.contentRect;
			if (!width || !height) return;
			renderer.setSize(width, height, false);
			camera.aspect = width / height;
			camera.zoom = Math.min(1, camera.aspect);
			camera.updateProjectionMatrix();
			draw();
		});
		resize.observe(canvas.current);
		return () => {
			resize.disconnect();
			view.current = null;
			for (const mesh of [chassis, front]) {
				mesh.geometry.dispose();
				mesh.material.dispose();
			}
			renderer.dispose();
		};
	}, [ready]);

	useEffect(() => {
		if (!q) return;
		view.current.chassis.quaternion.set(q.x, q.y, q.z, q.w);
		view.current.draw();
	}, [q]);
	return ready ? (
		<canvas ref={canvas} aria-label="Robot orientation with the front in gold" />
	) : (
		'Select a Pose3d entry with a sample at the cursor.'
	);
}
createRoot(document.getElementById('root')).render(<Orientation />);

import { DoubleSide, Line, MeshBasicMaterial, Object3D, SphereGeometry } from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { isMesh } from '@/three/robot-loading';
import { dataColor, shade } from '@/theme/series-palette';

// The model can be light or dark in either theme. Keep the axes bright over a dark keyline.
const red = shade(dataColor('categorical-red', true), 70);
const green = shade(dataColor('categorical-green', true), 75);
const blue = shade(dataColor('categorical-blue', true), 70);
const neutral = dataColor('neutral', true);
const light = shade(neutral, 95);
const dark = shade(neutral, 10);
const colors: Record<string, string> = { X: red, Y: green, Z: blue, XY: blue, XZ: green, YZ: red };

function isLine(object: Object3D): object is Line {
	return object instanceof Line;
}

function stroke(geometry: LineGeometry, color: string, width: number, opacity: number) {
	const material = new LineMaterial({
		color,
		linewidth: width,
		opacity,
		transparent: true,
		depthTest: false,
		depthWrite: false,
		toneMapped: false,
		// TransformControls mirrors axes facing away from the camera.
		side: DoubleSide,
		forceSinglePass: true,
	});
	const result = new Line2(geometry, material);
	result.renderOrder = 3;
	return result;
}

export function styleGizmo(
	controls: (Object3D & { connect: (element: HTMLElement) => void; dispose: () => void }) | null,
) {
	if (!controls) {
		return undefined;
	}
	// Fiber leaves primitives to their owner. Reconnect if React reattaches the same ref after hiding the editor.
	if ('domElement' in controls && controls.domElement instanceof HTMLElement) {
		controls.connect(controls.domElement);
	}
	styleHandles(controls);
	return () => controls.dispose();
}

/** Only change the visible handles. TransformControls keeps its own picking geometry and hover feedback. */
function styleHandles(controls: Object3D) {
	const gizmo = controls.getObjectByProperty('type', 'TransformControlsGizmo');
	if (!gizmo || !('gizmo' in gizmo)) {
		return;
	}
	const groups: unknown = gizmo.gizmo;
	if (
		groups === null ||
		typeof groups !== 'object' ||
		!('translate' in groups) ||
		!('rotate' in groups) ||
		!(groups.translate instanceof Object3D) ||
		!(groups.rotate instanceof Object3D)
	) {
		return;
	}
	for (const group of [groups.translate, groups.rotate]) {
		for (const handle of group.children.slice()) {
			const { name } = handle;
			const color = colors[name] ?? light;
			// Omit the outer ring's four ticks and the corners on the plane handles.
			if (name === 'E' && isMesh(handle) && !(handle instanceof Line2)) {
				group.remove(handle);
				continue;
			}
			if (isLine(handle)) {
				group.remove(handle);
				if (name.length === 2) {
					continue;
				}

				const geometry = new LineGeometry().setPositions(
					new Float32Array(handle.geometry.getAttribute('position').array),
				);
				const axis = name in colors;
				const width = axis ? 3 : 1.5;
				const line = stroke(geometry, color, width, axis ? 1 : name === 'E' ? 0.8 : 0.4);
				const outline = stroke(geometry, dark, width + 2, axis ? 0.8 : 0.4);
				outline.renderOrder = 2;
				line.name = name;
				line.add(outline);
				group.add(line);
			} else if (isMesh(handle) && handle.material instanceof MeshBasicMaterial) {
				handle.material.color.set(color);
				if (name.length === 2) {
					handle.material.opacity = 0.45;
				} else if (name === 'XYZ' || group === groups.rotate) {
					handle.geometry.computeBoundingSphere();
					const { x, y, z } = handle.geometry.boundingSphere!.center;
					handle.geometry = new SphereGeometry(name === 'XYZ' ? 0.075 : 0.05).translate(x, y, z);
					handle.material.opacity = 1;
				}
			}
		}
	}
}

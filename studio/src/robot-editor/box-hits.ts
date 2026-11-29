// Which meshes a box dragged over the Robot editor's 3D view selects, see the Box select requirement in the spec
import { Box3, type Camera, type Mesh, Vector3 } from 'three';

/** A box on screen, in pixels from the canvas's top left corner */
export type ScreenBox = { left: number; top: number; width: number; height: number };

/** Where points in the scene are drawn, in pixels from a box's top left corner */
function projector(box: ScreenBox, canvas: { width: number; height: number }, camera: Camera) {
	const point = new Vector3();
	return (x: number, y: number, z: number) => {
		point.set(x, y, z).project(camera);
		return {
			x: ((point.x + 1) / 2) * canvas.width - box.left,
			y: ((1 - point.y) / 2) * canvas.height - box.top,
		};
	};
}

/** Where a mesh's bounds are drawn, in pixels from a box's top left corner */
function screenBounds(mesh: Mesh, project: ReturnType<typeof projector>) {
	const { min, max } = new Box3().setFromObject(mesh);
	const bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
	for (const x of [min.x, max.x]) {
		for (const y of [min.y, max.y]) {
			for (const z of [min.z, max.z]) {
				const corner = project(x, y, z);
				bounds.left = Math.min(bounds.left, corner.x);
				bounds.top = Math.min(bounds.top, corner.y);
				bounds.right = Math.max(bounds.right, corner.x);
				bounds.bottom = Math.max(bounds.bottom, corner.y);
			}
		}
	}
	return bounds;
}

/** Whether a mesh's bounds are drawn wholly inside a box */
export function holds(box: ScreenBox, canvas: { width: number; height: number }, camera: Camera) {
	const project = projector(box, canvas, camera);
	return (mesh: Mesh) => {
		const { left, top, right, bottom } = screenBounds(mesh, project);
		return left >= 0 && top >= 0 && right <= box.width && bottom <= box.height;
	};
}

/** Whether the line from p to q has a triangle's third point r on one side, and all of a box's corners on the other */
function separates(px: number, py: number, qx: number, qy: number, rx: number, ry: number, box: ScreenBox): boolean {
	const side = (x: number, y: number) => (qx - px) * (y - py) - (qy - py) * (x - px);
	const inner = side(rx, ry);
	return (
		side(0, 0) * inner < 0 &&
		side(box.width, 0) * inner < 0 &&
		side(0, box.height) * inner < 0 &&
		side(box.width, box.height) * inner < 0
	);
}

/** Whether any of a mesh's triangles are drawn inside a box, even partly */
export function touches(box: ScreenBox, canvas: { width: number; height: number }, camera: Camera) {
	const project = projector(box, canvas, camera);
	const point = new Vector3();
	return (mesh: Mesh) => {
		const { left, top, right, bottom } = screenBounds(mesh, project);
		if (right < 0 || bottom < 0 || left > box.width || top > box.height) {
			return false;
		}
		if (left >= 0 && top >= 0 && right <= box.width && bottom <= box.height) {
			return true;
		}
		const position = mesh.geometry.getAttribute('position');
		const drawn = new Float32Array(position.count * 2);
		for (let vertex = 0; vertex < position.count; vertex++) {
			point.fromBufferAttribute(position, vertex).applyMatrix4(mesh.matrixWorld);
			const { x, y } = project(point.x, point.y, point.z);
			drawn[vertex * 2] = x;
			drawn[vertex * 2 + 1] = y;
		}
		const { index } = mesh.geometry;
		const corners = index?.count ?? position.count;
		for (let corner = 0; corner + 2 < corners; corner += 3) {
			const a = (index ? index.getX(corner) : corner) * 2;
			const b = (index ? index.getX(corner + 1) : corner + 1) * 2;
			const c = (index ? index.getX(corner + 2) : corner + 2) * 2;
			const ax = drawn[a]!;
			const ay = drawn[a + 1]!;
			const bx = drawn[b]!;
			const by = drawn[b + 1]!;
			const cx = drawn[c]!;
			const cy = drawn[c + 1]!;
			const apart =
				Math.max(ax, bx, cx) < 0 ||
				Math.max(ay, by, cy) < 0 ||
				Math.min(ax, bx, cx) > box.width ||
				Math.min(ay, by, cy) > box.height ||
				separates(ax, ay, bx, by, cx, cy, box) ||
				separates(bx, by, cx, cy, ax, ay, box) ||
				separates(cx, cy, ax, ay, bx, by, box);
			if (!apart) {
				return true;
			}
		}
		return false;
	};
}

import { BufferAttribute, BufferGeometry, Group, Matrix4, Mesh, type Object3D, OrthographicCamera } from 'three';
import { expect, test } from 'vite-plus/test';
import { holds, touches } from '@/robot-editor/box-hits';
import { editorNodes, nodesInBox } from '@/robot-editor/editor-model';

// Looking down at the XY plane, which a 200 px canvas draws from x = -1 at its left and y = 1 at its top
const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
camera.position.z = 5;
camera.updateMatrixWorld();
const canvas = { width: 200, height: 200 };

function triangle(points: number[], index?: number[]): Mesh {
	const geometry = new BufferGeometry();
	geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
	if (index) {
		geometry.setIndex(index);
	}
	return new Mesh(geometry);
}

test('a box dragged right to left selects meshes whose triangles it touches, not just their bounds', () => {
	// x and y from -0.5 to 0.5
	const box = { left: 50, top: 50, width: 100, height: 100 };
	// Along the diagonal, with bounds that cover the box's corner but no triangle in it
	const diagonal = triangle([-0.9, -0.9, 0, 0.9, 0.9, 0, 0.9, 0.85, 0]);
	const upperLeft = { left: 10, top: 10, width: 50, height: 50 };
	// Covering the box, without a corner in it
	const cover = triangle([0, 0, 0, -1, -1, 0, 3, -1, 0, -1, 3, 0], [1, 2, 3]);
	const small = triangle([0, 0, 0, 0.1, 0, 0, 0, 0.1, 0]);
	const moved = triangle([0, 0, 0, 0.1, 0, 0, 0, 0.1, 0]);
	moved.position.x = 0.45;

	expect(touches(upperLeft, canvas, camera)(diagonal)).toBe(false);
	expect(touches(box, canvas, camera)(diagonal)).toBe(true);
	expect(touches(box, canvas, camera)(cover)).toBe(true);
	expect(holds(box, canvas, camera)(cover)).toBe(false);
	expect(holds(box, canvas, camera)(small)).toBe(true);
	// Placed partly outside by its matrix
	expect(holds(box, canvas, camera)(moved)).toBe(false);
	expect(touches(box, canvas, camera)(moved)).toBe(true);
	expect(touches({ left: 160, top: 0, width: 40, height: 40 }, canvas, camera)(moved)).toBe(false);
});

/** A node of the model, see `keepNodeNames()` */
function node(name: string, children: Object3D[]): Object3D {
	const object = new Group();
	object.userData['nodeName'] = name;
	return object.add(...children);
}

const near = (x: number, y: number) => triangle([x, y, 0, x + 0.1, y, 0, x, y + 0.1, 0]);

test('a box selects the largest nodes whose parts it selects, with a part touched by touching any of its faces', () => {
	const root = new Group().add(
		node('Robot', [
			// A face in the box and a face outside it
			node('Tube', [near(0, 0), near(0.8, 0.8)]),
			node('Bolt', [near(-0.2, -0.2)]),
			node('Plate', [near(-0.9, 0.8)]),
		]),
		node('Frame', [node('Rail', [near(0.1, -0.3)]), node('Gusset', [near(0.3, 0.2)])]),
	);
	const model = { root, ...editorNodes(root) };
	const box = { left: 50, top: 50, width: 100, height: 100 };
	const names = (nodes: number[]) => nodes.map((index) => model.nodes[index]!.name);

	expect(names(nodesInBox(model, new Matrix4(), touches(box, canvas, camera), true))).toEqual([
		'Tube',
		'Bolt',
		'Frame',
	]);
	expect(names(nodesInBox(model, new Matrix4(), holds(box, canvas, camera), false))).toEqual(['Bolt', 'Frame']);
});

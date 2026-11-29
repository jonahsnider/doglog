// Bounds of the Robot editor's model where a mount places it. Each mesh's box is measured once where the CAD placed it,
// so a new mount, ex. each step of dragging the model, only transforms the boxes' corners.
import { Box3, type Matrix4, type Object3D, Vector3 } from 'three';
import type { EditorModel } from '@/robot-editor/editor-model';
import { isMesh } from '@/three/robot-loading';

type Measured = {
	/** The corners of each mesh's box in the model's coordinates, 8 points of 3 numbers per mesh */
	readonly corners: Float64Array;
	/** The node each mesh is in, by its index */
	readonly node: Int32Array;
	last?: { key: string; boxes: readonly Box3[] };
	lastNodes?: { key: string; bounds: readonly Box3[] };
};

const measuredModels = new WeakMap<EditorModel, Measured>();

function measure(model: EditorModel): Measured {
	let measured = measuredModels.get(model);
	if (measured !== undefined) {
		return measured;
	}
	model.root.matrix.identity();
	model.root.matrixAutoUpdate = false;
	model.root.updateMatrixWorld(true);
	const indexes = new Map(model.nodes.map(({ object }, index) => [object, index]));
	const corners: number[] = [];
	const nodes: number[] = [];
	const corner = new Vector3();
	model.root.traverse((object) => {
		if (!isMesh(object)) {
			return;
		}
		const { geometry } = object;
		if (geometry.boundingBox === null) {
			geometry.computeBoundingBox();
		}
		const { min, max } = geometry.boundingBox!;
		for (const x of [min.x, max.x]) {
			for (const y of [min.y, max.y]) {
				for (const z of [min.z, max.z]) {
					corner.set(x, y, z).applyMatrix4(object.matrixWorld);
					corners.push(corner.x, corner.y, corner.z);
				}
			}
		}
		// The node it's in is the closest node above it, or itself
		let node = -1;
		for (let current: Object3D | null = object; node === -1 && current !== null; current = current.parent) {
			node = indexes.get(current) ?? -1;
		}
		nodes.push(node);
	});
	measured = { corners: Float64Array.from(corners), node: Int32Array.from(nodes) };
	measuredModels.set(model, measured);
	return measured;
}

/**
 * Each mesh's bounds once `matrix` places the model, the same as `Box3.setFromObject()` gives for it there. Kept for
 * the last matrix, so measures of the same mount share them. The boxes mustn't be changed.
 */
export function meshBoxes(model: EditorModel, matrix: Matrix4): readonly Box3[] {
	const measured = measure(model);
	const key = matrix.elements.join(',');
	if (measured.last?.key === key) {
		return measured.last.boxes;
	}
	const { corners } = measured;
	const e = matrix.elements;
	const boxes: Box3[] = [];
	for (let start = 0; start < corners.length; start += 24) {
		const box = new Box3();
		for (let point = start; point < start + 24; point += 3) {
			const x = corners[point]!;
			const y = corners[point + 1]!;
			const z = corners[point + 2]!;
			// An affine transform, so the result doesn't need dividing by w
			const px = e[0] * x + e[4] * y + e[8] * z + e[12];
			const py = e[1] * x + e[5] * y + e[9] * z + e[13];
			const pz = e[2] * x + e[6] * y + e[10] * z + e[14];
			box.min.set(Math.min(box.min.x, px), Math.min(box.min.y, py), Math.min(box.min.z, pz));
			box.max.set(Math.max(box.max.x, px), Math.max(box.max.y, py), Math.max(box.max.z, pz));
		}
		boxes.push(box);
	}
	measured.last = { key, boxes };
	return boxes;
}

/** Whether each mesh is inside one of `nodes`, by the order `meshBoxes()` gives them in */
export function meshesIn(model: EditorModel, nodes: readonly number[]): boolean[] {
	const inside = new Uint8Array(model.nodes.length);
	const mark = (node: number) => {
		inside[node] = 1;
		for (const child of model.nodes[node]!.children) {
			mark(child);
		}
	};
	for (const node of nodes) {
		mark(node);
	}
	return [...measure(model).node].map((node) => node !== -1 && inside[node] === 1);
}

/**
 * Each node's bounds where the CAD placed it, by its index, in robot coordinates once `mount` places the model. A node
 * without meshes has an empty box. Kept for the last mount, since every node is measured at once.
 */
export function nodeBounds(model: EditorModel, mount: Matrix4): readonly Box3[] {
	const measured = measure(model);
	const key = mount.elements.join(',');
	if (measured.lastNodes?.key === key) {
		return measured.lastNodes.bounds;
	}
	const bounds = model.nodes.map(() => new Box3());
	for (const [mesh, box] of meshBoxes(model, mount).entries()) {
		const node = measured.node[mesh]!;
		if (node !== -1) {
			bounds[node]!.union(box);
		}
	}
	// Children come after their parents, see `modelNodes()`
	for (let index = model.nodes.length - 1; index >= 0; index--) {
		const { parent } = model.nodes[index]!;
		if (parent !== undefined) {
			bounds[parent]!.union(bounds[index]!);
		}
	}
	measured.lastNodes = { key, bounds };
	return bounds;
}

/** The bounds of nodes where the CAD placed them, in robot coordinates once `mount` places the model, `undefined` without any */
export function boundsOf(model: EditorModel, nodes: Iterable<number>, mount: Matrix4): Box3 | undefined {
	const all = nodeBounds(model, mount);
	const bounds = new Box3();
	for (const node of nodes) {
		bounds.union(all[node]!);
	}
	return bounds.isEmpty() ? undefined : bounds;
}

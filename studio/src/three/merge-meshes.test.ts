import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import { Matrix4, Vector3 } from 'three';
import { beforeAll, expect, test } from 'vite-plus/test';
import { type MergeGeometry, mergeMeshes } from '@/three/merge-meshes';

beforeAll(() => MeshoptSimplifier.ready);

/** A triangle in the XY plane, facing +Z */
const triangle: MergeGeometry = {
	position: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
	normal: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
	uv: undefined,
	color: undefined,
	index: new Uint32Array([0, 1, 2]),
};

/** A flat square from (0, 0) to (1, 1) of `size` × `size` quads, facing +Z */
function grid(size: number): MergeGeometry {
	const position: number[] = [];
	for (let y = 0; y <= size; y++) {
		for (let x = 0; x <= size; x++) {
			position.push(x / size, y / size, 0);
		}
	}
	const index: number[] = [];
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			const corner = y * (size + 1) + x;
			index.push(corner, corner + 1, corner + size + 2, corner, corner + size + 2, corner + size + 1);
		}
	}
	return {
		position: new Float32Array(position),
		normal: new Float32Array(position.length).map((_, i) => (i % 3 === 2 ? 1 : 0)),
		uv: undefined,
		color: undefined,
		index: new Uint32Array(index),
	};
}

/** The direction a merged triangle faces from its winding, which is what the GPU culls and lights by */
function facing(position: Float32Array, index: Uint32Array, triangleStart: number): Vector3 {
	const [a, b, c] = [0, 1, 2].map((i) => new Vector3().fromArray(position, index[triangleStart + i]! * 3));
	return b!.clone().sub(a!).cross(c!.clone().sub(a!)).normalize();
}

test('places each instance and keeps mirrored instances facing out', () => {
	const moved = new Matrix4().makeTranslation(5, 0, 0);
	const mirrored = new Matrix4().makeScale(1, 1, -1);
	const [mesh, ...others] = mergeMeshes(
		[triangle],
		[
			{ geometry: 0, material: 0, matrix: moved.toArray() },
			{ geometry: 0, material: 0, matrix: mirrored.toArray() },
		],
	);

	expect(others).toEqual([]);
	expect([...mesh!.position]).toEqual([5, 0, 0, 6, 0, 0, 5, 1, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0]);
	// The mirrored copy now faces -Z, and its winding has to agree with its normal or it's drawn inside out
	expect([...mesh!.normal.subarray(9, 12)]).toEqual([0, 0, -1]);
	expect(facing(mesh!.position, mesh!.index, 0).toArray()).toEqual([0, 0, 1]);
	expect(facing(mesh!.position, mesh!.index, 3).toArray()).toEqual([0, 0, -1]);
});

test('merges by material and simplifies without changing the shape', () => {
	const meshes = mergeMeshes(
		[triangle, grid(20)],
		[
			{ geometry: 0, material: 1, matrix: new Matrix4().toArray() },
			{ geometry: 1, material: 0, matrix: new Matrix4().makeTranslation(0, 0, 2).toArray() },
		],
	);

	expect(meshes.map(({ material }) => material).toSorted((a, b) => a - b)).toEqual([0, 1]);
	const square = meshes.find(({ material }) => material === 0)!;
	// 800 triangles of a flat square need only a handful
	expect(square.index.length / 3).toBeLessThan(20);
	// Still exactly the 1 × 1 square 2 m up, with no holes or overhangs
	let area = 0;
	for (let start = 0; start < square.index.length; start += 3) {
		const [a, b, c] = [0, 1, 2].map((i) => new Vector3().fromArray(square.position, square.index[start + i]! * 3));
		area += b!.clone().sub(a!).cross(c!.clone().sub(a!)).length() / 2;
		expect([a, b, c].every((point) => point!.z === 2)).toBe(true);
	}
	expect(area).toBeCloseTo(1, 6);
	const points = new Set([...square.index].map((i) => [...square.position.subarray(i * 3, i * 3 + 3)].join(',')));
	expect(['0,0,2', '0,1,2', '1,0,2', '1,1,2'].every((corner) => points.has(corner))).toBe(true);
});

test("gives each instance's vertices its color and depth offset", () => {
	const [mesh, ...others] = mergeMeshes(
		[triangle],
		[
			{ geometry: 0, material: 0, matrix: new Matrix4().toArray(), color: [1, 0.5, 0], depthOffset: 0 },
			{
				geometry: 0,
				material: 0,
				matrix: new Matrix4().makeTranslation(5, 0, 0).toArray(),
				color: [0, 0.25, 1],
				depthOffset: -4,
			},
		],
	);

	expect(others).toEqual([]);
	expect(mesh!.color?.itemSize).toBe(3);
	expect([...mesh!.color!.array]).toEqual([1, 0.5, 0, 1, 0.5, 0, 1, 0.5, 0, 0, 0.25, 1, 0, 0.25, 1, 0, 0.25, 1]);
	expect([...mesh!.depthOffset!]).toEqual([0, 0, 0, -4, -4, -4]);
	// Each color stays with its own instance's triangle
	expect(mesh!.position[mesh!.index[3]! * 3]).toBeGreaterThanOrEqual(5);
});

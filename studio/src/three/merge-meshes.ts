// Merges a model's meshes into one mesh per material, simplified within a fraction of a millimeter, so CAD exports with
// tens of thousands of parts draw in a few hundred draw calls. Runs in `merge-worker.ts`, see `mergeModel()`.
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import { Matrix3, Matrix4 } from 'three';

/** How far simplified geometry may stray from the model, in the model's units (meters) */
const maxSimplifyError = 0.0002;

export type MergeGeometry = {
	/** xyz per vertex */
	readonly position: Float32Array;
	/** xyz per vertex */
	readonly normal: Float32Array;
	readonly uv: Float32Array | undefined;
	readonly color: { readonly array: Float32Array; readonly itemSize: number } | undefined;
	readonly index: Uint32Array;
};

/** A mesh in the model: its geometry, its material, and its column-major matrix in the model */
export type MergeInstance = {
	readonly geometry: number;
	readonly material: number;
	readonly matrix: readonly number[];
	/** Instances are only merged with others of the same group, ex. a robot part. 0 when left out. */
	readonly group?: number;
	/** Each vertex records it as its `node` attribute, ex. to tell which node of a model was clicked */
	readonly node?: number;
	/** Linear RGB each vertex records as its color, for a material that takes its color from its vertices */
	readonly color?: readonly number[];
	/** Each vertex records it as its `depthOffset` attribute, for a material that offsets depth by its vertices */
	readonly depthOffset?: number;
};

export type MergedMesh = {
	readonly material: number;
	readonly group: number;
	/** The `node` of each vertex's instance, when its instances have one */
	readonly node: Float32Array | undefined;
	/** The `depthOffset` of each vertex's instance, when its instances have one */
	readonly depthOffset: Float32Array | undefined;
	readonly position: Float32Array;
	readonly normal: Float32Array;
	readonly uv: Float32Array | undefined;
	readonly color: { readonly array: Float32Array; readonly itemSize: number } | undefined;
	readonly index: Uint32Array;
};

/** A geometry simplified and without its unused vertices */
export type Compacted = MergeGeometry & { readonly vertices: number };

function compact(geometry: MergeGeometry, error: number): Compacted {
	const [index] = MeshoptSimplifier.simplify(geometry.index, geometry.position, 3, 0, error, ['ErrorAbsolute']);
	const [remap, vertices] = MeshoptSimplifier.compactMesh(index);
	const pick = (source: Float32Array, size: number) => {
		const target = new Float32Array(vertices * size);
		for (let from = 0; from < remap.length; from++) {
			const to = remap[from]!;
			if (to !== 0xff_ff_ff_ff) {
				for (let component = 0; component < size; component++) {
					target[to * size + component] = source[from * size + component]!;
				}
			}
		}
		return target;
	};
	return {
		position: pick(geometry.position, 3),
		normal: pick(geometry.normal, 3),
		uv: geometry.uv && pick(geometry.uv, 2),
		color: geometry.color && {
			array: pick(geometry.color.array, geometry.color.itemSize),
			itemSize: geometry.color.itemSize,
		},
		index,
		vertices,
	};
}

/** The largest scale a matrix applies along any axis */
function maxScale(matrix: Matrix4): number {
	const e = matrix.elements;
	return Math.max(Math.hypot(e[0], e[1], e[2]), Math.hypot(e[4], e[5], e[6]), Math.hypot(e[8], e[9], e[10]));
}

/**
 * Simplify the geometries the instances use, after `MeshoptSimplifier.ready`. Each is simplified once for all its
 * instances, within the error at the largest scale it's drawn at.
 */
export function compactGeometries(
	geometries: readonly MergeGeometry[],
	instances: readonly MergeInstance[],
): Map<number, Compacted> {
	const scales = new Map<number, number>();
	for (const { geometry, matrix } of instances) {
		scales.set(geometry, Math.max(scales.get(geometry) ?? 0, maxScale(new Matrix4().fromArray(matrix))));
	}
	return new Map(
		[...scales].map(([geometry, scale]) => [geometry, compact(geometries[geometry]!, maxSimplifyError / scale)]),
	);
}

/** Merge meshes with the same group and material, from their geometries simplified by `compactGeometries()` */
export function mergeCompacted(
	compacted: ReadonlyMap<number, Compacted>,
	instances: readonly MergeInstance[],
): MergedMesh[] {
	const byKey = new Map<
		string,
		{
			group: number;
			material: number;
			parts: {
				geometry: Compacted;
				matrix: Matrix4;
				node?: number;
				color?: readonly number[];
				depthOffset?: number;
			}[];
		}
	>();
	for (const { geometry, material, matrix, group = 0, node, color, depthOffset } of instances) {
		const key = `${group} ${material}`;
		const merged = byKey.get(key) ?? { group, material, parts: [] };
		merged.parts.push({
			geometry: compacted.get(geometry)!,
			matrix: new Matrix4().fromArray(matrix),
			node,
			color,
			depthOffset,
		});
		byKey.set(key, merged);
	}
	return [...byKey.values()].map(({ group, material, parts }) => {
		// Every geometry of a material has to have an attribute for the merged mesh to have it
		const uv = parts.every(({ geometry }) => geometry.uv !== undefined);
		const tinted = parts.every(({ color }) => color !== undefined);
		const colorSize = tinted ? 3 : parts[0]!.geometry.color?.itemSize;
		const color =
			colorSize !== undefined && (tinted || parts.every(({ geometry }) => geometry.color?.itemSize === colorSize));
		const vertexCount = parts.reduce((sum, { geometry }) => sum + geometry.vertices, 0);
		const indexCount = parts.reduce((sum, { geometry }) => sum + geometry.index.length, 0);
		const nodes = parts.every(({ node }) => node !== undefined);
		const offsets = parts.every(({ depthOffset }) => depthOffset !== undefined);
		const merged = {
			material,
			group,
			node: nodes ? new Float32Array(vertexCount) : undefined,
			depthOffset: offsets ? new Float32Array(vertexCount) : undefined,
			position: new Float32Array(vertexCount * 3),
			normal: new Float32Array(vertexCount * 3),
			uv: uv ? new Float32Array(vertexCount * 2) : undefined,
			color: color ? { array: new Float32Array(vertexCount * colorSize), itemSize: colorSize } : undefined,
			index: new Uint32Array(indexCount),
		};

		let vertexStart = 0;
		let indexStart = 0;
		const normalMatrix = new Matrix3();
		for (const { geometry, matrix, node, color: tint, depthOffset } of parts) {
			const m = matrix.elements;
			const n = normalMatrix.getNormalMatrix(matrix).elements;
			for (let vertex = 0; vertex < geometry.vertices; vertex++) {
				const from = vertex * 3;
				const to = (vertexStart + vertex) * 3;
				const [x, y, z] = [geometry.position[from]!, geometry.position[from + 1]!, geometry.position[from + 2]!];
				merged.position[to] = m[0] * x + m[4] * y + m[8] * z + m[12];
				merged.position[to + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
				merged.position[to + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
				const [nx, ny, nz] = [geometry.normal[from]!, geometry.normal[from + 1]!, geometry.normal[from + 2]!];
				const tx = n[0] * nx + n[3] * ny + n[6] * nz;
				const ty = n[1] * nx + n[4] * ny + n[7] * nz;
				const tz = n[2] * nx + n[5] * ny + n[8] * nz;
				const length = Math.hypot(tx, ty, tz) || 1;
				merged.normal[to] = tx / length;
				merged.normal[to + 1] = ty / length;
				merged.normal[to + 2] = tz / length;
			}
			merged.node?.fill(node!, vertexStart, vertexStart + geometry.vertices);
			merged.depthOffset?.fill(depthOffset!, vertexStart, vertexStart + geometry.vertices);
			merged.uv?.set(geometry.uv!, vertexStart * 2);
			if (tint === undefined) {
				merged.color?.array.set(geometry.color!.array, vertexStart * colorSize!);
			} else {
				for (let vertex = vertexStart; vertex < vertexStart + geometry.vertices; vertex++) {
					merged.color!.array.set(tint, vertex * 3);
				}
			}
			// A mirrored instance turns its triangles inside out, which three.js undoes per object. Merged, each triangle's
			// winding is flipped instead.
			const mirrored = matrix.determinant() < 0;
			for (let index = 0; index < geometry.index.length; index += 3) {
				merged.index[indexStart + index] = vertexStart + geometry.index[index]!;
				merged.index[indexStart + index + 1] = vertexStart + geometry.index[index + (mirrored ? 2 : 1)]!;
				merged.index[indexStart + index + 2] = vertexStart + geometry.index[index + (mirrored ? 1 : 2)]!;
			}
			vertexStart += geometry.vertices;
			indexStart += geometry.index.length;
		}
		return merged;
	});
}

/** Merge meshes with the same group and material, after `MeshoptSimplifier.ready` */
export function mergeMeshes(geometries: readonly MergeGeometry[], instances: readonly MergeInstance[]): MergedMesh[] {
	return mergeCompacted(compactGeometries(geometries, instances), instances);
}

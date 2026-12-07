// Merges a model's meshes off the main thread, see `mergeModel()`
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import {
	type Compacted,
	compactGeometries,
	type MergeGeometry,
	type MergeInstance,
	type MergedMesh,
	mergeCompacted,
} from '@/three/merge-meshes';

/**
 * A model's geometries packed into a few arrays, since posting tens of thousands of small arrays to a worker takes
 * seconds. `layout` has 7 numbers per geometry: its first vertex, its vertex count, its first index, its index count,
 * its first uv or -1, its first color or -1, and its color size.
 */
export type PackedGeometries = {
	readonly position: Float32Array;
	readonly normal: Float32Array;
	readonly uv: Float32Array;
	readonly color: Float32Array;
	readonly index: Uint32Array;
	readonly layout: Int32Array;
};

/**
 * The first request has the model's geometries, which the worker simplifies once and keeps, so later requests can
 * merge the same instances in other groups quickly, ex. after making a robot part in the editor
 */
export type MergeRequest = { readonly geometries?: PackedGeometries; readonly instances: MergeInstance[] };
export type MergeResponse = { readonly meshes: MergedMesh[] } | { readonly error: string };

function unpack({ position, normal, uv, color, index, layout }: PackedGeometries): MergeGeometry[] {
	const geometries: MergeGeometry[] = [];
	for (let start = 0; start < layout.length; start += 7) {
		const [vertexStart, vertices, indexStart, indices, uvStart, colorStart, colorSize] = layout.subarray(
			start,
			start + 7,
		);
		geometries.push({
			position: position.subarray(vertexStart! * 3, (vertexStart! + vertices!) * 3),
			normal: normal.subarray(vertexStart! * 3, (vertexStart! + vertices!) * 3),
			uv: uvStart === -1 ? undefined : uv.subarray(uvStart, uvStart! + vertices! * 2),
			color:
				colorStart === -1
					? undefined
					: { array: color.subarray(colorStart, colorStart! + vertices! * colorSize!), itemSize: colorSize! },
			index: index.subarray(indexStart, indexStart! + indices!),
		});
	}
	return geometries;
}

function buffersOf(meshes: readonly MergedMesh[]): ArrayBufferLike[] {
	return meshes.flatMap(({ position, normal, uv, color, index, node, depthOffset }) =>
		[position, normal, uv, color?.array, index, node, depthOffset]
			.filter((array) => array !== undefined)
			.map(({ buffer }) => buffer),
	);
}

let compacted: Map<number, Compacted> | undefined;

self.addEventListener('message', ({ data }: MessageEvent<MergeRequest>) => {
	const merge = async () => {
		await MeshoptSimplifier.ready;
		if (data.geometries !== undefined) {
			compacted = compactGeometries(unpack(data.geometries), data.instances);
		}
		if (compacted === undefined) {
			throw new Error('The first request needs the geometries');
		}
		return mergeCompacted(compacted, data.instances);
	};
	merge().then(
		(meshes) => postMessage({ meshes } satisfies MergeResponse, { transfer: buffersOf(meshes) }),
		(error: unknown) => postMessage({ error: String(error) } satisfies MergeResponse),
	);
});

// Merges a robot model's meshes on the main thread's side: packs them for `merge-worker.ts` and builds the merged meshes
import {
	BufferAttribute,
	BufferGeometry,
	Group,
	type InterleavedBufferAttribute,
	type Material,
	Mesh,
	type Object3D,
} from 'three';
import type { MergeInstance } from '@/three/merge-meshes';
import type { MergeRequest, MergeResponse, PackedGeometries } from '@/three/merge-worker';

/** Copy an attribute's values to `target` as plain floats, undoing any interleaving, quantization, or normalization */
function copyAttribute(attribute: BufferAttribute | InterleavedBufferAttribute, target: Float32Array, start: number) {
	const { count, itemSize } = attribute;
	for (let index = 0; index < count; index++) {
		for (let component = 0; component < itemSize; component++) {
			target[start + index * itemSize + component] = attribute.getComponent(index, component);
		}
	}
}

/** Pack geometries for `merge-worker.ts`, see `PackedGeometries` */
function packGeometries(sources: readonly BufferGeometry[]): PackedGeometries {
	const geometries = sources.map((source) => {
		if (source.hasAttribute('normal')) {
			return source;
		}
		const geometry = source.clone();
		geometry.computeVertexNormals();
		return geometry;
	});
	const sizes = { vertices: 0, indices: 0, uv: 0, color: 0 };
	for (const geometry of geometries) {
		const vertices = geometry.getAttribute('position').count;
		sizes.vertices += vertices;
		sizes.indices += geometry.index?.count ?? vertices;
		sizes.uv += geometry.hasAttribute('uv') ? vertices * 2 : 0;
		sizes.color += geometry.hasAttribute('color') ? vertices * geometry.getAttribute('color').itemSize : 0;
	}
	const packed = {
		position: new Float32Array(sizes.vertices * 3),
		normal: new Float32Array(sizes.vertices * 3),
		uv: new Float32Array(sizes.uv),
		color: new Float32Array(sizes.color),
		index: new Uint32Array(sizes.indices),
		layout: new Int32Array(geometries.length * 7),
	};
	const at = { vertices: 0, indices: 0, uv: 0, color: 0 };
	for (const [number, geometry] of geometries.entries()) {
		const vertices = geometry.getAttribute('position').count;
		const indices = geometry.index?.count ?? vertices;
		const color = geometry.getAttribute('color');
		copyAttribute(geometry.getAttribute('position'), packed.position, at.vertices * 3);
		copyAttribute(geometry.getAttribute('normal'), packed.normal, at.vertices * 3);
		if (geometry.hasAttribute('uv')) {
			copyAttribute(geometry.getAttribute('uv'), packed.uv, at.uv);
		}
		if (color !== undefined) {
			copyAttribute(color, packed.color, at.color);
		}
		for (let index = 0; index < indices; index++) {
			packed.index[at.indices + index] = geometry.index?.getX(index) ?? index;
		}
		packed.layout.set(
			[
				at.vertices,
				vertices,
				at.indices,
				indices,
				geometry.hasAttribute('uv') ? at.uv : -1,
				color === undefined ? -1 : at.color,
				color?.itemSize ?? 0,
			],
			number * 7,
		);
		at.vertices += vertices;
		at.indices += indices;
		at.uv += geometry.hasAttribute('uv') ? vertices * 2 : 0;
		at.color += color === undefined ? 0 : vertices * color.itemSize;
	}
	return packed;
}

/**
 * Merge a model's opaque meshes into one mesh per material, simplified in a worker, so a CAD export with tens of
 * thousands of parts draws in a few hundred draw calls. See-through meshes are kept as they are, since three.js sorts
 * them back to front by object.
 */
export async function mergeModel(model: Object3D): Promise<Object3D> {
	model.updateMatrixWorld(true);
	const geometries = new Map<BufferGeometry, number>();
	const materials = new Map<Material, number>();
	const instances: MergeInstance[] = [];
	const seeThrough: Mesh[] = [];
	model.traverse((object) => {
		// Typed, since `instanceof Mesh` types a mesh's geometry and material as `any`
		const mesh: Mesh | undefined = object instanceof Mesh ? object : undefined;
		if (mesh === undefined || Array.isArray(mesh.material)) {
			return;
		}
		if (mesh.material.transparent) {
			seeThrough.push(mesh);
			return;
		}
		if (!geometries.has(mesh.geometry)) {
			geometries.set(mesh.geometry, geometries.size);
		}
		if (!materials.has(mesh.material)) {
			materials.set(mesh.material, materials.size);
		}
		instances.push({
			geometry: geometries.get(mesh.geometry)!,
			material: materials.get(mesh.material)!,
			matrix: mesh.matrixWorld.toArray(),
		});
	});

	const merged = new Group();
	for (const mesh of seeThrough) {
		mesh.matrix.copy(mesh.matrixWorld);
		mesh.matrixAutoUpdate = false;
		merged.add(mesh);
	}
	if (instances.length === 0) {
		return merged;
	}
	const request: MergeRequest = { geometries: packGeometries([...geometries.keys()]), instances };
	const worker = new Worker(new URL('./merge-worker.ts', import.meta.url), { type: 'module' });
	const response = await new Promise<MergeResponse>((resolve, reject) => {
		worker.addEventListener('message', ({ data }: MessageEvent<MergeResponse>) => resolve(data));
		worker.addEventListener('error', (event) => reject(new Error(event.message)));
		const { position, normal, uv, color, index, layout } = request.geometries;
		worker.postMessage(request, { transfer: [position, normal, uv, color, index, layout].map(({ buffer }) => buffer) });
	}).finally(() => worker.terminate());
	if ('error' in response) {
		throw new Error(response.error);
	}
	const byIndex = [...materials.keys()];
	for (const { material, position, normal, uv, color, index } of response.meshes) {
		const geometry = new BufferGeometry();
		geometry.setAttribute('position', new BufferAttribute(position, 3));
		geometry.setAttribute('normal', new BufferAttribute(normal, 3));
		if (uv !== undefined) {
			geometry.setAttribute('uv', new BufferAttribute(uv, 2));
		}
		if (color !== undefined) {
			geometry.setAttribute('color', new BufferAttribute(color.array, color.itemSize));
		}
		geometry.setIndex(new BufferAttribute(index, 1));
		merged.add(new Mesh(geometry, byIndex[material]));
	}
	return merged;
}

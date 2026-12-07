// Merges a robot model's meshes on the main thread's side: packs them for `merge-worker.ts` and builds the merged meshes
import {
	BufferAttribute,
	BufferGeometry,
	Group,
	type InterleavedBufferAttribute,
	type Material,
	Mesh,
	MeshStandardMaterial,
	type Object3D,
	Texture,
} from 'three';
import type { MergeInstance, MergedMesh } from '@/three/merge-meshes';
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

/** How far a polygon offset unit moves a vertex's depth from -1 to 1, a step of a 24-bit depth buffer */
const depthUnit = 2 ** -23;

/**
 * Offsets depth by each vertex's `depthOffset` attribute, in polygon offset units, so parts offset by different amounts
 * can share a material. Like `polygonOffsetUnits`, without the slope `polygonOffsetFactor` adds.
 */
function offsetDepthByVertex(material: Material): void {
	material.customProgramCacheKey = () => 'vertex-depth-offset';
	material.onBeforeCompile = (shader) => {
		shader.vertexShader = shader.vertexShader
			.replace('#include <common>', '#include <common>\nattribute float depthOffset;')
			.replace(
				'#include <project_vertex>',
				`#include <project_vertex>\ngl_Position.z += depthOffset * ${depthUnit} * gl_Position.w;`,
			);
	};
}

/**
 * A copy of `material` that takes its color and depth offset from its vertices, shared by the materials that only
 * differ from it in those, so CAD exports with a material for each color and part size merge into a few meshes, see
 * `prepare()` in `robot-loading.ts`. `undefined` for materials with textures or their own vertex colors.
 */
function sharedMaterial(
	material: Material,
	shared: Map<string, MeshStandardMaterial>,
): { material: MeshStandardMaterial; color: number[]; depthOffset: number } | undefined {
	if (
		!(material instanceof MeshStandardMaterial) ||
		material.vertexColors ||
		material.polygonOffsetFactor !== 0 ||
		Object.values(material).some((value) => value instanceof Texture)
	) {
		return undefined;
	}
	// Left out of the key, `JSON.stringify()` skips them
	const key = JSON.stringify({
		...material.toJSON(),
		uuid: undefined,
		name: undefined,
		color: undefined,
		polygonOffset: undefined,
		polygonOffsetUnits: undefined,
	});
	let copy = shared.get(key);
	if (copy === undefined) {
		copy = material.clone();
		copy.color.setRGB(1, 1, 1);
		copy.vertexColors = true;
		copy.polygonOffset = false;
		copy.polygonOffsetUnits = 0;
		offsetDepthByVertex(copy);
		shared.set(key, copy);
	}
	return {
		material: copy,
		color: material.color.toArray(),
		depthOffset: material.polygonOffset ? material.polygonOffsetUnits : 0,
	};
}

/** A model's meshes as instances for `merge-worker.ts`, with their geometries and materials by number */
function collectInstances(model: Object3D, nodeOf?: (mesh: Mesh) => number) {
	model.updateMatrixWorld(true);
	const geometries = new Map<BufferGeometry, number>();
	const materials = new Map<Material, number>();
	const shared = new Map<string, MeshStandardMaterial>();
	const instances: MergeInstance[] = [];
	model.traverse((object) => {
		// Typed, since `instanceof Mesh` types a mesh's geometry and material as `any`
		const mesh: Mesh | undefined = object instanceof Mesh ? object : undefined;
		if (mesh === undefined || Array.isArray(mesh.material)) {
			return;
		}
		if (!geometries.has(mesh.geometry)) {
			geometries.set(mesh.geometry, geometries.size);
		}
		const colored = mesh.geometry.hasAttribute('color') ? undefined : sharedMaterial(mesh.material, shared);
		const material = colored?.material ?? mesh.material;
		if (!materials.has(material)) {
			materials.set(material, materials.size);
		}
		instances.push({
			geometry: geometries.get(mesh.geometry)!,
			material: materials.get(material)!,
			matrix: mesh.matrixWorld.toArray(),
			node: nodeOf?.(mesh),
			color: colored?.color,
			depthOffset: colored?.depthOffset,
		});
	});
	return { geometries: [...geometries.keys()], materials: [...materials.keys()], instances };
}

function mergeRequest(worker: Worker, request: MergeRequest): Promise<MergedMesh[]> {
	return new Promise<MergeResponse>((resolve, reject) => {
		const onMessage = ({ data }: MessageEvent<MergeResponse>) => {
			worker.removeEventListener('message', onMessage);
			resolve(data);
		};
		worker.addEventListener('message', onMessage);
		worker.addEventListener('error', (event) => reject(new Error(event.message)), { once: true });
		const transfer = request.geometries ? Object.values(request.geometries).map(({ buffer }) => buffer) : [];
		worker.postMessage(request, { transfer });
	}).then((response) => {
		if ('error' in response) {
			throw new Error(response.error);
		}
		return response.meshes;
	});
}

/** Meshes from the worker's merged meshes, each with its `group` in `userData` */
function meshesOf(merged: readonly MergedMesh[], materials: readonly Material[]): Mesh[] {
	return merged.map(({ material, group, node, depthOffset, position, normal, uv, color, index }) => {
		const geometry = new BufferGeometry();
		geometry.setAttribute('position', new BufferAttribute(position, 3));
		geometry.setAttribute('normal', new BufferAttribute(normal, 3));
		if (uv !== undefined) {
			geometry.setAttribute('uv', new BufferAttribute(uv, 2));
		}
		if (color !== undefined) {
			geometry.setAttribute('color', new BufferAttribute(color.array, color.itemSize));
		}
		if (node !== undefined) {
			geometry.setAttribute('node', new BufferAttribute(node, 1));
		}
		if (depthOffset !== undefined) {
			geometry.setAttribute('depthOffset', new BufferAttribute(depthOffset, 1));
		}
		geometry.setIndex(new BufferAttribute(index, 1));
		const mesh = new Mesh(geometry, materials[material]);
		mesh.userData['group'] = group;
		return mesh;
	});
}

const newWorker = () => new Worker(new URL('./merge-worker.ts', import.meta.url), { type: 'module' });

/**
 * Merge a model's meshes into one mesh per material, simplified in a worker, so a CAD export with tens of thousands of
 * parts draws in a few hundred draw calls. See-through materials don't write depth (see `loadModelFile()`), so their
 * merged triangles look nearly the same in whatever order they're drawn.
 */
export async function mergeModel(model: Object3D): Promise<Object3D> {
	const { geometries, materials, instances } = collectInstances(model);
	const merged = new Group();
	if (instances.length === 0) {
		return merged;
	}
	const worker = newWorker();
	try {
		merged.add(
			...meshesOf(await mergeRequest(worker, { geometries: packGeometries(geometries), instances }), materials),
		);
	} finally {
		worker.terminate();
	}
	return merged;
}

/**
 * Merges every mesh of a model, see-through ones too, with each vertex's node from `nodeOf` as its `node` attribute.
 * Its worker keeps the simplified geometries, so merging again in other groups is quick, ex. after making a part.
 */
export class ModelMerger {
	readonly #worker = newWorker();
	readonly #materials: readonly Material[];
	readonly #instances: readonly MergeInstance[];
	/** Requests are sent one at a time, so each response is for the request before it */
	#queue: Promise<unknown>;

	constructor(model: Object3D, nodeOf: (mesh: Mesh) => number) {
		const { geometries, materials, instances } = collectInstances(model, nodeOf);
		this.#materials = materials;
		this.#instances = instances;
		// Simplifies the geometries at the scales they're drawn at, see `compactGeometries()`
		this.#queue = mergeRequest(this.#worker, { geometries: packGeometries(geometries), instances });
	}

	/** Merge the meshes of each group, by each mesh's node */
	merge(groupOf: (node: number) => number): Promise<Mesh[]> {
		const instances = this.#instances.map((instance) => ({ ...instance, group: groupOf(instance.node!) }));
		const merged = this.#queue.then(() => mergeRequest(this.#worker, { instances }));
		this.#queue = merged.catch(() => undefined);
		return merged.then((meshes) => meshesOf(meshes, this.#materials));
	}

	dispose(): void {
		this.#worker.terminate();
	}
}

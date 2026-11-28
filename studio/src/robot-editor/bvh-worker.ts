// Builds bounding volume hierarchies for the Robot editor's merged meshes off the main thread, see `buildBvhs()`
import { BufferAttribute, BufferGeometry } from 'three';
import { MeshBVH, type SerializedBVH } from 'three-mesh-bvh';

export type BvhRequest = { readonly position: Float32Array; readonly index: Uint32Array };
export type BvhResponse = { readonly bvh: SerializedBVH } | { readonly error: string };

self.addEventListener('message', ({ data }: MessageEvent<BvhRequest>) => {
	try {
		const geometry = new BufferGeometry();
		geometry.setAttribute('position', new BufferAttribute(data.position, 3));
		geometry.setIndex(new BufferAttribute(data.index, 1));
		const bvh = MeshBVH.serialize(new MeshBVH(geometry));
		const buffers = [...bvh.roots, ...(bvh.index ? [bvh.index.buffer] : [])];
		postMessage({ bvh } satisfies BvhResponse, { transfer: buffers });
	} catch (error) {
		postMessage({ error: String(error) } satisfies BvhResponse);
	}
});

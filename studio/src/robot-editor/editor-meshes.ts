// Loads the Robot editor's model, merges it into one mesh per part and material, and prepares it to be pointed at
import { useEffect, useState } from 'react';
import type { Mesh } from 'three';
import { acceleratedRaycast, MeshBVH } from 'three-mesh-bvh';
import type { BvhRequest, BvhResponse } from '@/robot-editor/bvh-worker';
import { type EditorModel, editorModel } from '@/robot-editor/editor-model';
import { loadModelFile } from '@/three/robot-loading';
import { listModelFiles, type RobotProject } from '@/three/robot-projects';

export type EditorModelState =
	| { readonly status: 'loading' }
	| { readonly status: 'loaded'; readonly model: EditorModel }
	| { readonly status: 'error'; readonly message: string };

/** Load a robot's model for the editor, without merging or splitting it, see `editorModel()` */
export function useEditorModel(project: RobotProject, file: string | undefined): EditorModelState | undefined {
	const [result, setResult] = useState<{ project: RobotProject; file: string; state: EditorModelState }>();
	useEffect(() => {
		if (file === undefined) {
			return undefined;
		}
		let model: EditorModel | undefined;
		let cancelled = false;
		const load = async () => {
			try {
				const loaded = editorModel(await loadModelFile(project, file));
				if (cancelled) {
					loaded.merger.dispose();
					return;
				}
				model = loaded;
				setResult({ project, file, state: { status: 'loaded', model: loaded } });
			} catch (error) {
				if (!cancelled) {
					setResult({
						project,
						file,
						state: { status: 'error', message: error instanceof Error ? error.message : String(error) },
					});
				}
			}
		};
		void load();
		return () => {
			cancelled = true;
			model?.merger.dispose();
		};
	}, [project, file]);
	if (file === undefined) {
		return undefined;
	}
	return result?.project === project && result.file === file ? result.state : { status: 'loading' };
}

/** Build each mesh's BVH in a worker, one at a time, so the editor stays responsive */
async function buildBvhs(meshes: readonly Mesh[], cancelled: () => boolean): Promise<void> {
	const worker = new Worker(new URL('./bvh-worker.ts', import.meta.url), { type: 'module' });
	const build = async ({ geometry }: Mesh) => {
		const index = geometry.index?.array;
		if (cancelled() || !(index instanceof Uint32Array)) {
			return;
		}
		const request: BvhRequest = {
			position: Float32Array.from(geometry.getAttribute('position').array),
			index: index.slice(),
		};
		const response = await new Promise<BvhResponse>((resolve) => {
			worker.addEventListener('message', ({ data }: MessageEvent<BvhResponse>) => resolve(data), { once: true });
			worker.postMessage(request, { transfer: [request.position.buffer, request.index.buffer] });
		});
		if ('error' in response) {
			throw new Error(response.error);
		}
		// Sets the geometry's index to the one the BVH sorted its triangles by
		geometry.boundsTree = MeshBVH.deserialize(response.bvh, geometry);
	};
	try {
		// One after another, since the worker answers one request at a time
		await meshes.reduce<Promise<void>>((previous, mesh) => previous.then(() => build(mesh)), Promise.resolve());
	} finally {
		worker.terminate();
	}
}

/**
 * The model's meshes merged by the group `groupOf` puts each node in, ex. the robot's body and its parts, and whether
 * they're ready to be pointed at. Merges again when the groups change, keeping the last meshes until it's done.
 */
export function useMergedMeshes(
	model: EditorModel | undefined,
	groups: Int32Array | undefined,
): { meshes: readonly Mesh[] | undefined; pointable: boolean; error: string | undefined } {
	const key = groups?.join(',');
	const [merged, setMerged] = useState<{ key: string; meshes: readonly Mesh[]; pointable: boolean }>();
	const [error, setError] = useState<string>();
	useEffect(() => {
		if (model === undefined || key === undefined) {
			return undefined;
		}
		let cancelled = false;
		const groupsOf = key.split(',').map(Number);
		const merge = async () => {
			const meshes = await model.merger.merge((node) => groupsOf[node]!);
			if (cancelled) {
				return;
			}
			for (const mesh of meshes) {
				mesh.raycast = acceleratedRaycast;
			}
			setMerged((previous) => {
				for (const mesh of previous?.meshes ?? []) {
					mesh.geometry.dispose();
				}
				return { key, meshes, pointable: false };
			});
			await buildBvhs(meshes, () => cancelled);
			if (!cancelled) {
				setMerged((previous) => (previous?.meshes === meshes ? { ...previous, pointable: true } : previous));
			}
		};
		merge().catch((reason: unknown) => {
			if (!cancelled) {
				setError(reason instanceof Error ? reason.message : String(reason));
			}
		});
		return () => {
			cancelled = true;
		};
	}, [model, key]);
	return { meshes: merged?.meshes, pointable: merged !== undefined && merged.key === key && merged.pointable, error };
}

/** The project's `.glb` models, listed again when the editor saves a new file. */
export function useModelFiles(project: RobotProject, revision: number): readonly string[] | undefined {
	const [files, setFiles] = useState<{ project: RobotProject; revision: number; files: readonly string[] }>();
	useEffect(() => {
		let cancelled = false;
		const list = async () => {
			const found = await listModelFiles(project);
			if (!cancelled) {
				setFiles({ project, revision, files: found });
			}
		};
		void list();
		return () => {
			cancelled = true;
		};
	}, [project, revision]);
	return files?.project === project && files.revision === revision ? files.files : undefined;
}

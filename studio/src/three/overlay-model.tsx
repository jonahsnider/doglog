import { useEffect, useState } from 'react';
import { Material, type Object3D } from 'three';
import { type ExtensionFiles, readModel, useExtensionFiles } from '@/extensions/files';
import { gltfLoader } from './gltf-loader';
import { isMesh } from './robot-loading';

const models = new WeakMap<ExtensionFiles, Map<string, Promise<Object3D | undefined>>>();

async function load(files: ExtensionFiles, path: string) {
	try {
		const bytes = await readModel(files, path);
		const result = await gltfLoader.parseAsync(bytes.slice().buffer, '');
		return result.scene;
	} catch (error) {
		files.report(path, error);
		return undefined;
	}
}

function instance(model: Object3D, opacity: number) {
	const copy = model.clone();
	const materials: Material[] = [];
	if (opacity < 1) {
		copy.traverse((node) => {
			if (isMesh(node) && node.material instanceof Material) {
				node.material = node.material.clone();
				node.material.opacity *= opacity;
				node.material.transparent = true;
				node.material.depthWrite = false;
				materials.push(node.material);
			}
		});
	}
	return { copy, materials };
}
export function OverlayModel({ extensionId, path, opacity }: { extensionId: string; path: string; opacity: number }) {
	const files = useExtensionFiles(extensionId);
	const [model, setModel] = useState<Object3D>();
	useEffect(() => {
		if (!files) {
			return undefined;
		}
		let current = true;
		const assets = models.get(files) ?? new Map<string, Promise<Object3D | undefined>>();
		models.set(files, assets);
		const pending = assets.get(path) ?? load(files, path);
		assets.set(path, pending);
		void pending.then((result) => {
			if (current) {
				setModel(result);
			}
			return undefined;
		});
		return () => {
			current = false;
		};
	}, [files, path]);
	const drawing = model && instance(model, opacity);
	useEffect(
		() => () => {
			for (const material of drawing?.materials ?? []) {
				material.dispose();
			}
		},
		[drawing],
	);
	return drawing ? <primitive object={drawing.copy} /> : null;
}

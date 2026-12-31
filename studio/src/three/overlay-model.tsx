import { useEffect, useState } from 'react';
import { Material, type Object3D } from 'three';
import { reportDiagnostic } from '@/extensions/diagnostics';
import { bundle } from '@/extensions/log-parsers';
import { type Extension, useExtensions } from '@/extensions/manager';
import { gltfLoader } from './gltf-loader';
import { isMesh } from './robot-loading';

const models = new WeakMap<Extension, Map<string, Promise<Object3D | undefined>>>();

async function load(extension: Extension, path: string) {
	try {
		const bytes = await bundle({ extension, parser: { name: path, entrypoint: path } }, AbortSignal.timeout(15000));
		if (bytes === undefined) {
			throw new Error('Model file missing.');
		}
		// Only load embedded resources. A relative URI would resolve against Studio's origin.
		const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
		if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(16, true) !== 0x4e4f534a) {
			throw new Error('Expected a GLB model.');
		}
		JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + view.getUint32(12, true))), (key, value: unknown) => {
			if (key === 'uri' && (typeof value !== 'string' || !value.startsWith('data:'))) {
				throw new Error('Embed all model assets in the GLB file.');
			}
			return value;
		});
		const result = await gltfLoader.parseAsync(bytes.slice().buffer, '');
		return result.scene;
	} catch (error) {
		reportDiagnostic(extension.key, '', 'error', `${path}: ${String(error)}`);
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
	const extension = useExtensions().find((item) => item.active && item.manifest.id === extensionId);
	const [model, setModel] = useState<Object3D>();
	useEffect(() => {
		if (!extension) {
			return undefined;
		}
		let current = true;
		const assets = models.get(extension) ?? new Map<string, Promise<Object3D | undefined>>();
		models.set(extension, assets);
		const pending = assets.get(path) ?? load(extension, path);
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
	}, [extension, path]);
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

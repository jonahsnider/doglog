import { useSelector } from '@tanstack/react-store';
import { createAtom, type ReadonlyAtom } from '@tanstack/store';
import { save } from '@tauri-apps/plugin-dialog';
import { writeFile } from '@tauri-apps/plugin-fs';
import { createElement } from 'react';
import { toastManager } from '@/components/toast';
import { downloadFile } from '@/lib/download-file';
import { formatSize } from '@/sync/format';
import type { CompressionStage } from '@/three/compress-glb';
import type { CompressionMessage } from '@/three/compress-glb-worker';
import { projectFileReader, type RobotProject } from '@/three/robot-projects';

const stageDescriptions = {
	decode: 'Decoding model (2/4)',
	optimize: 'Optimizing geometry (3/4)',
	encode: 'Encoding compressed GLB (4/4)',
} satisfies Record<CompressionStage, string>;

function CompressionProgress({ description }: { description: ReadonlyAtom<string> }): string {
	return useSelector(description);
}

async function compress(
	input: ArrayBuffer,
	onStage: (stage: CompressionStage) => void,
): Promise<Uint8Array<ArrayBuffer>> {
	const worker = new Worker(new URL('../three/compress-glb-worker.ts', import.meta.url), { type: 'module' });
	try {
		return await new Promise((resolve, reject) => {
			worker.addEventListener('message', ({ data }: MessageEvent<CompressionMessage>) => {
				if ('stage' in data) {
					onStage(data.stage);
				} else if ('error' in data) {
					reject(new Error(data.error));
				} else {
					resolve(data.bytes);
				}
			});
			worker.addEventListener('error', (event) => reject(new Error(event.message || 'The compression worker stopped')));
			worker.postMessage(input, [input]);
		});
	} finally {
		worker.terminate();
	}
}

/**
 * Export a smaller copy of the model, or replace a Cloud robot's model with it. Returns whether the desktop app saved a
 * file or the Cloud model was replaced.
 */
export async function compressRobotModel(project: RobotProject, file: string): Promise<boolean> {
	const filename = file.split(/[/\\]/u).at(-1)!;
	const description = createAtom('Reading model file (1/4)');
	const toast = toastManager.add({
		type: 'loading',
		title: `Compressing ${filename}…`,
		description: createElement(CompressionProgress, { description }),
	});
	try {
		const input = await projectFileReader(project)(file);
		if (input === undefined) {
			throw new Error(`The project folder doesn't have ${file}.`);
		}
		const originalSize = input.byteLength;
		const bytes = await compress(input, (stage) => {
			description.set(stageDescriptions[stage]);
		});
		if (bytes.byteLength >= originalSize) {
			toastManager.update(toast, { title: 'No smaller copy created', description: filename });
			return false;
		}
		// A Cloud robot's model is replaced in the team's storage, see the cloud-robot-projects spec
		if (project.cloud) {
			const { replaceCloudModel } = await import('@/cloud/cloud-robot-models');
			await replaceCloudModel(
				project.cloud,
				file,
				bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
			);
			toastManager.update(toast, {
				type: 'success',
				title: 'Replaced the model with a compressed copy',
				description: `${filename} shrank from ${formatSize(originalSize)} to ${formatSize(bytes.byteLength)}`,
			});
			return true;
		}
		const destination = `${file.replace(/\.glb$/iu, '')}_compressed.glb`;
		let outputName = destination.split(/[/\\]/u).at(-1)!;
		if (STUDIO_DESKTOP) {
			toastManager.close(toast);
			const chosen = await save({
				defaultPath: `${project.path}/${destination}`,
				filters: [{ name: 'GLB model', extensions: ['glb'] }],
			});
			if (chosen === null) {
				return false;
			}
			await writeFile(chosen, bytes, { createNew: true });
			outputName = chosen.split(/[/\\]/u).at(-1)!;
		} else {
			downloadFile(new Blob([bytes], { type: 'model/gltf-binary' }), outputName);
		}
		toastManager.update(toast, {
			type: 'success',
			title: STUDIO_DESKTOP ? 'Compressed model saved' : 'Model download started',
			description: `${outputName} shrank from ${formatSize(originalSize)} to ${formatSize(bytes.byteLength)}`,
		});
		return STUDIO_DESKTOP;
	} catch (error) {
		toastManager.update(toast, {
			type: 'error',
			title: "Couldn't compress the model",
			description: error instanceof Error ? error.message : String(error),
		});
		return false;
	}
}

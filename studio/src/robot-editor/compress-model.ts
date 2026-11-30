import { save } from '@tauri-apps/plugin-dialog';
import { writeFile } from '@tauri-apps/plugin-fs';
import { toastManager } from '@/components/toast';
import { downloadFile } from '@/lib/download-file';
import { formatSize } from '@/sync/format';
import type { CompressionResult } from '@/three/compress-glb-worker';
import { projectFileReader, type RobotProject } from '@/three/robot-projects';

async function compress(input: ArrayBuffer): Promise<Uint8Array<ArrayBuffer>> {
	const worker = new Worker(new URL('../three/compress-glb-worker.ts', import.meta.url), { type: 'module' });
	try {
		return await new Promise((resolve, reject) => {
			worker.addEventListener('message', ({ data }: MessageEvent<CompressionResult>) => {
				if ('error' in data) {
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

/** Export a smaller copy of the model. Returns whether the desktop app saved a file. */
export async function compressRobotModel(project: RobotProject, file: string): Promise<boolean> {
	const filename = file.split(/[/\\]/u).at(-1)!;
	const toast = toastManager.add({ type: 'loading', title: `Compressing ${filename}…` });
	try {
		const input = await projectFileReader(project)(file);
		if (input === undefined) {
			throw new Error(`The project folder doesn't have ${file}.`);
		}
		const originalSize = input.byteLength;
		const bytes = await compress(input);
		if (bytes.byteLength >= originalSize) {
			toastManager.update(toast, { title: 'No smaller copy created', description: filename });
			return false;
		}
		const destination = `${file.replace(/\.glb$/iu, '')}_compressed.glb`;
		let outputName = destination.split(/[/\\]/u).at(-1)!;
		if (STUDIO_DESKTOP) {
			const chosen = await save({
				defaultPath: `${project.path}/${destination}`,
				filters: [{ name: 'GLB model', extensions: ['glb'] }],
			});
			if (chosen === null) {
				toastManager.close(toast);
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
			description: `${outputName} · ${formatSize(originalSize)} → ${formatSize(bytes.byteLength)}`,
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

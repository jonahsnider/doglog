// Models in the team's Cloud robot projects: uploading one, replacing one with a compressed copy, and removing ones no
// robot uses, see the cloud-robot-projects spec's models in Cloud projects
import { invoke } from '@tauri-apps/api/core';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { teamStorageStore } from '@/storage/team-storage';
import {
	cantReachModels,
	type CloudModel,
	type CloudProject,
	cloudDraftStore,
	cloudFileReader,
	latestCloudProject,
	storagePath,
} from '@/three/cloud-robots';
import { modelPaths } from '@/three/project-files';
import { live, type ModelFile, modelFile, saveProject, uploadModels } from './cloud-robot-projects';

export type ChosenModel = { readonly name: string; readonly bytes: ArrayBuffer; readonly localPath?: string };

/** A `.glb` model the user chose from the device, `undefined` when they cancel. Call it from a click. */
export async function chooseModel(): Promise<ChosenModel | undefined> {
	if (STUDIO_DESKTOP) {
		const path = await openDialog({
			title: 'Choose a robot model',
			filters: [{ name: 'GLB model', extensions: ['glb'] }],
		});
		return path === null
			? undefined
			: {
					name: path.split(/[/\\]/u).at(-1)!,
					bytes: await invoke<ArrayBuffer>('read_file', { path }),
					localPath: path,
				};
	}
	const file = await new Promise<File | undefined>((resolve) => {
		const input = document.createElement('input');
		input.type = 'file';
		input.accept = '.glb,model/gltf-binary';
		input.addEventListener('change', () => resolve(input.files?.[0]));
		input.addEventListener('cancel', () => resolve(undefined));
		input.click();
	});
	return file && { name: file.name, bytes: await file.arrayBuffer() };
}

const withoutBytes = ({ path, size, sha256 }: ModelFile): CloudModel => ({ path, size, sha256 });

/**
 * Change a project's models, uploading `upload` first. A draft keeps them until it's saved, see `CloudDraft`, others
 * save the project with its latest config.
 */
async function changeModels(
	opened: CloudProject,
	action: string,
	change: (models: readonly CloudModel[]) => CloudModel[],
	upload?: ModelFile,
): Promise<CloudProject> {
	const latest = latestCloudProject(opened);
	const draft = cloudDraftStore.get();
	if (latest.revision === 0 && draft?.project.projectId === latest.projectId) {
		const bytes = new Map(draft.bytes);
		if (upload) {
			bytes.set(upload.sha256, upload.bytes);
		}
		cloudDraftStore.set({ ...draft, project: { ...latest, models: change(latest.models) }, bytes });
		return latest;
	}
	const context = live(action);
	const why = cantReachModels();
	if (why !== undefined) {
		throw new Error(why);
	}
	if (upload) {
		await uploadModels(latest.folder, [upload]);
	}
	const { folder, file, config } = latest;
	await saveProject(context, latest.projectId, latest.revision, {
		folder,
		file,
		config,
		models: change(latest.models),
	});
	return latest;
}

/** Upload a model to a project at its file name, replacing the project's model with that name */
export async function uploadCloudModel(project: CloudProject, chosen: ChosenModel): Promise<void> {
	const file = await modelFile(chosen.name, chosen.bytes, chosen.localPath);
	await changeModels(
		project,
		'upload models',
		(models) => [...models.filter(({ path }) => path !== file.path), withoutBytes(file)],
		file,
	);
}

/** Replace a project's model in the team's storage, ex. with a compressed copy */
export async function replaceCloudModel(project: CloudProject, path: string, bytes: ArrayBuffer): Promise<void> {
	const file = await modelFile(path, bytes);
	await changeModels(
		project,
		'replace models',
		(models) => models.map((model) => (model.path === path ? withoutBytes(file) : model)),
		file,
	);
}

/** Remove a model no saved robot uses from a project, then from the team's storage */
export async function removeCloudModel(project: CloudProject, path: string): Promise<void> {
	const latest = latestCloudProject(project);
	if (latest.revision > 0) {
		const { readRobotConfigs } = await import('@/three/robot-config');
		if (modelPaths(await readRobotConfigs(cloudFileReader(latest))).has(path)) {
			throw new Error(`A saved robot uses ${path}, pick another model for it and save first`);
		}
	}
	const removed = await changeModels(project, 'remove models', (models) =>
		models.filter((model) => model.path !== path),
	);
	if (removed.revision > 0) {
		const { createStorage } = await import('@/storage/client');
		// A model left behind shows in the storage's files
		await createStorage(teamStorageStore.get()!.connection)
			.remove(storagePath(removed.folder, path))
			.catch(() => {});
	}
}

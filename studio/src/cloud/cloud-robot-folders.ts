// Robot projects added on the device whose robots are also in a Cloud project: whether they differ, and saving the Cloud
// project to the folder, see the cloud-robot-projects spec's differences from Cloud
import { type CloudProject, cloudFileReader, sha256 } from '@/three/cloud-robots';
import { modelPaths } from '@/three/project-files';
import type { ReadProjectFile } from '@/three/robot-config';
import {
	projectFileReader,
	reloadProjectFolder,
	type RobotProject,
	writeProjectModel,
	writeRobotConfig,
} from '@/three/robot-projects';
import { readConfigFile } from './cloud-robot-projects';

/** Whether a project's model at `path` is missing or isn't the same as the Cloud project's */
async function modelDiffers(read: ReadProjectFile, cloud: CloudProject, path: string): Promise<boolean> {
	const model = cloud.models.find((other) => other.path === path);
	const bytes = await read(path).catch(() => undefined);
	return (
		model === undefined ||
		bytes === undefined ||
		bytes.byteLength !== model.size ||
		(await sha256(bytes)) !== model.sha256
	);
}

/** Whether an added project's config or the models its robots use differ from the Cloud project's */
export async function differsFromCloud(project: RobotProject, cloud: CloudProject): Promise<boolean> {
	const read = projectFileReader(project);
	const config = await readConfigFile(read);
	// Projects without a doglog.jsonc can't be shared
	if (config === undefined) {
		return false;
	}
	if (config.text !== cloud.config) {
		return true;
	}
	const { readRobotConfigs } = await import('@/three/robot-config');
	const paths = [...modelPaths(await readRobotConfigs(read))];
	return (await Promise.all(paths.map((path) => modelDiffers(read, cloud, path)))).includes(true);
}

/**
 * Write the Cloud project's config to an added project's config, and its models that are missing or different into the
 * folder. The web app asks to change the folder, so call it from a click.
 */
export async function saveToFolder(project: RobotProject, cloud: CloudProject): Promise<void> {
	const read = projectFileReader(project);
	const local = await readConfigFile(read);
	await writeRobotConfig(project, local?.file ?? cloud.file, cloud.config);
	const changed = await Promise.all(cloud.models.map((model) => modelDiffers(read, cloud, model.path)));
	const readCloud = cloudFileReader(cloud);
	for (const [index, model] of cloud.models.entries()) {
		if (changed[index] === true) {
			// react-doctor-disable-next-line react-doctor/async-await-in-loop -- One at a time, so big models aren't all in memory
			const bytes = await readCloud(model.path); // oxlint-disable-line no-await-in-loop
			// react-doctor-disable-next-line react-doctor/async-await-in-loop -- Written after it's read
			await writeProjectModel(project, model.path, bytes!); // oxlint-disable-line no-await-in-loop
		}
	}
	await reloadProjectFolder(project);
}

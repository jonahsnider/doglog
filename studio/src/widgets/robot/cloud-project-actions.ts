// Cloud robot project actions from Settings' robot projects list, with toasts, see the cloud-robot-projects spec
import { toastManager } from '@/components/toast';
import { type CloudProject, createCloudDraft } from '@/three/cloud-robots';
import type { RobotProject } from '@/three/robot-projects';

export async function removeFromCloud(project: CloudProject): Promise<void> {
	const { removeCloudProject } = await import('@/cloud/cloud-robot-projects');
	await removeCloudProject(project);
}

export async function saveToFolder(project: RobotProject, cloud: CloudProject): Promise<void> {
	const { saveToFolder: save } = await import('@/cloud/cloud-robot-folders');
	await save(project, cloud);
	toastManager.add({ type: 'success', title: `Saved ${cloud.folder} to the folder` });
}

/** Share an added project with the team, or upload it again when its robots are already in Cloud */
export function shareWithTeam(project: RobotProject, update: boolean): void {
	void import('@/cloud/cloud-robot-projects').then(({ shareWithToast }) => shareWithToast(project, update));
}

/** Set up a Cloud robot from a model on the device, see the cloud-robot-projects spec's make a Cloud robot from a model */
export async function newCloudRobot(open: (name: string) => void): Promise<void> {
	try {
		const { chooseModel } = await import('@/cloud/cloud-robot-models');
		const chosen = await chooseModel();
		if (chosen !== undefined) {
			open((await createCloudDraft(chosen.name, chosen.bytes)).name);
		}
	} catch (error) {
		toastManager.add({
			type: 'error',
			title: "Couldn't open the model",
			description: error instanceof Error ? error.message : String(error),
		});
	}
}

// The Robot editor's actions on a Cloud robot's models, see the cloud-robot-projects spec's models in Cloud projects
import { toastManager } from '@/components/toast';
import { sessionAtom } from '@/robot-editor/editor-state';

function showModelError(title: string, error: unknown): void {
	toastManager.add({ type: 'error', title, description: error instanceof Error ? error.message : String(error) });
}

/** Upload a model to a Cloud robot's project, call it from a click */
export async function uploadModel(onModelSaved: () => void): Promise<void> {
	const session = sessionAtom.get();
	if (session?.project.cloud === undefined) {
		return;
	}
	try {
		const { chooseModel, uploadCloudModel } = await import('@/cloud/cloud-robot-models');
		const chosen = await chooseModel();
		if (chosen !== undefined) {
			await uploadCloudModel(session.project.cloud, chosen);
			onModelSaved();
			toastManager.add({ type: 'success', title: `Uploaded ${chosen.name}` });
		}
	} catch (error) {
		showModelError("Couldn't upload the model", error);
	}
}

/** Remove a model from the edited Cloud robot's project, returns whether it was removed */
export async function removeModel(path: string): Promise<boolean> {
	const cloud = sessionAtom.get()?.project.cloud;
	if (cloud === undefined) {
		return false;
	}
	try {
		const { removeCloudModel } = await import('@/cloud/cloud-robot-models');
		await removeCloudModel(cloud, path);
		return true;
	} catch (error) {
		showModelError("Couldn't remove the model", error);
		return false;
	}
}

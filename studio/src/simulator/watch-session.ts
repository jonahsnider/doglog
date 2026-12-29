import { confirm } from '@tauri-apps/plugin-dialog';
import { toastManager } from '@/components/toast';
import { connectToHost, startLiveSession } from '@/data/source';
import { sourcesStore, sourceState } from '@/data/source-store';
import { sessionName } from './session';

export async function watchSession(host: string, ended = false): Promise<void> {
	if (!STUDIO_DESKTOP) {
		return;
	}
	const live = sourcesStore.get().live;
	if (live?.host === host) {
		if (live.status === 'disconnected' && !ended) {
			sourceState.liveGeneration++;
			await connectToHost(host, 'reconnecting');
		}
		return;
	}
	const generation = sourceState.liveGeneration;
	if (live && sessionName(live.host) === undefined && sourceState.liveData?.start !== undefined) {
		const replace = await confirm(
			'Switch to the simulator? This clears the current live recording. Export it first to keep it.',
			{ okLabel: 'Switch', cancelLabel: 'Cancel' },
		);
		if (!replace || generation !== sourceState.liveGeneration) {
			return;
		}
	}
	startLiveSession(host);
	await connectToHost(host, 'connecting');
	if (!ended && sourcesStore.get().live?.host === host && sourcesStore.get().live?.status === 'disconnected') {
		toastManager.add({ title: 'This simulator session is no longer running' });
	}
}

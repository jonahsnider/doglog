import { getRouter } from '@/agent/dashboard-handlers';
import { currentDashboard } from '@/commands/dashboard-commands';
import { simulatorHost } from '@/robot-target';
import { createAtom } from '@tanstack/store';
import { toastManager } from '@/components/toast';
import { connectToHost, startLiveSession, toggleHidden } from '@/data/source';
import { sourcesStore, sourceState } from '@/data/source-store';
import { sessionName } from './session';

export const switchRequestStore = createAtom<{ resolve: (replace: boolean) => void } | undefined>(undefined);

export async function confirmSimulatorSwitch(host: string): Promise<boolean> {
	const { live } = sourcesStore.get();
	const generation = sourceState.liveGeneration;
	if (live && live.host !== host && sessionName(live.host) === undefined && sourceState.liveData?.start !== undefined) {
		if (switchRequestStore.get()) {
			return false;
		}
		const replace = await new Promise<boolean>((resolve) => {
			switchRequestStore.set({ resolve });
		});
		if (!replace || generation !== sourceState.liveGeneration) {
			return false;
		}
	}
	return true;
}

export async function connectLocalSimulator(hadRecording: boolean): Promise<boolean> {
	// A recording can finish restoring or receive its first sample while the simulator starts.
	if (!hadRecording && sourceState.liveData?.start !== undefined && !(await confirmSimulatorSwitch(simulatorHost))) {
		return false;
	}
	const router = getRouter();
	if (!currentDashboard(router)) {
		void router.navigate({ to: '/' });
	}
	await connectSession(simulatorHost, false);
	return true;
}

export async function watchSession(host: string, ended = false): Promise<void> {
	if (STUDIO_DESKTOP && (await confirmSimulatorSwitch(host))) {
		await connectSession(host, ended);
	}
}

async function connectSession(host: string, ended: boolean): Promise<void> {
	const live = sourcesStore.get().live;
	if (live?.host === host) {
		if (host === simulatorHost && live.hidden === true) {
			toggleHidden(live);
		}
		if (live.status === 'disconnected' && !ended) {
			sourceState.liveGeneration++;
			await connectToHost(host, 'reconnecting');
		}
		return;
	}
	startLiveSession(host);
	await connectToHost(host, 'connecting');
	if (!ended && sourcesStore.get().live?.host === host && sourcesStore.get().live?.status === 'disconnected') {
		toastManager.add({ title: 'This simulator session is no longer running' });
	}
}

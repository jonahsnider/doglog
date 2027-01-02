import { canConnect } from '@/data/connect-target';
import { simulatorAddress } from './target';
import { getRouter } from '@/lib/app-router';
import { currentDashboard } from '@/commands/dashboard-commands';
import { simulatorHost } from '@/robot-target';
import { createAtom } from '@tanstack/store';
import { toastManager } from '@/components/toast';
import { connectToHost, startLiveSession, toggleHidden } from '@/data/source';
import { sourcesStore, sourceState } from '@/data/source-store';
import { sessionName } from './session';

export const switchRequestStore = createAtom<{ resolve: (replace: boolean) => void } | undefined>(undefined);

export async function watchSimulatorTarget(
	target: Parameters<typeof simulatorAddress>[0],
	caller: 'agent' | 'extension',
): Promise<void> {
	if (STUDIO_SYSTEMCORE) {
		throw new Error('Watch a simulator in Studio on the web or desktop.');
	}
	const address = simulatorAddress(target);
	const host = `watch:${address}`;
	const generation = sourceState.liveGeneration;
	if (caller === 'agent' && !(await canConnect(address))) {
		throw new Error(`Couldn't reach ${address}. Check that the simulator is running.`);
	}
	if (generation !== sourceState.liveGeneration || !(await confirmSimulatorSwitch(host, caller === 'extension'))) {
		throw new Error('The live source changed or the switch was canceled.');
	}
	const connecting = connectSession(host, false);
	const requestedAt = sourceState.liveGeneration;
	await connecting;
	if (requestedAt !== sourceState.liveGeneration || sourcesStore.get().live?.host !== host) {
		throw new Error('The simulator connection was replaced or closed.');
	}
}

export async function confirmSimulatorSwitch(host: string, prompt = true): Promise<boolean> {
	const { live } = sourcesStore.get();
	const generation = sourceState.liveGeneration;
	if (live && live.host !== host && sessionName(live.host) === undefined && sourceState.liveData?.start !== undefined) {
		if (!prompt) {
			throw new Error('Export or close the current live recording before switching simulators.');
		}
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
	if (await confirmSimulatorSwitch(host)) {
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

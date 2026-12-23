import { expect, test } from 'vite-plus/test';
import { sourcesStore } from '@/data/source-store';
import { canStartOrRestartSimulator, runningSimulatorStore, stoppableSimulatorStore } from './start-simulator';

test('Stop and Restart follow the local process without targeting it from a remote simulator', ({ onTestFinished }) => {
	const sources = sourcesStore.get();
	onTestFinished(() => {
		sourcesStore.set(sources);
		runningSimulatorStore.set(undefined);
	});
	const local = { type: 'live', host: 'localhost', status: 'connected' } as const;
	sourcesStore.set({ logs: [], live: local });
	expect(stoppableSimulatorStore.get()).toBeUndefined();
	expect(canStartOrRestartSimulator()).toBe(true);

	runningSimulatorStore.set('/robot');
	expect(stoppableSimulatorStore.get()).toBe('/robot');
	expect(canStartOrRestartSimulator()).toBe(true);
	sourcesStore.set({ logs: [], live: { ...local, host: 'wss://sim.test' } });
	expect(stoppableSimulatorStore.get()).toBeUndefined();
	expect(canStartOrRestartSimulator()).toBe(false);

	sourcesStore.set({ logs: [], live: { ...local, status: 'disconnected' } });
	expect(stoppableSimulatorStore.get()).toBe('/robot');
	expect(canStartOrRestartSimulator()).toBe(true);
	runningSimulatorStore.set(undefined);
	expect(stoppableSimulatorStore.get()).toBeUndefined();
	expect(canStartOrRestartSimulator()).toBe(true);
});

import { expect, test, onTestFinished } from 'vite-plus/test';
import { sourcesStore } from '@/data/source-store';
import { canStartOrRestartSimulator, runningSimulatorStore, stoppableSimulatorStore } from './start-simulator';

test.each(['wss://sim.test', 'simulator:one:physics'])(
	'Stop and Restart follow the local process after disconnecting from %s',
	(host) => {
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
		sourcesStore.set({ logs: [], live: { ...local, host } });
		expect(stoppableSimulatorStore.get()).toBeUndefined();
		expect(canStartOrRestartSimulator()).toBe(false);

		sourcesStore.set({ logs: [], live: { ...local, host, status: 'disconnected' } });
		expect(stoppableSimulatorStore.get()).toBe('/robot');
		expect(canStartOrRestartSimulator()).toBe(true);
		runningSimulatorStore.set(undefined);
		expect(stoppableSimulatorStore.get()).toBeUndefined();
		expect(canStartOrRestartSimulator()).toBe(true);
	},
);

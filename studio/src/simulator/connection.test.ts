/// <reference types="node" />
import { selectSession, sessionHost } from './session';
import { expect, test, vi } from 'vite-plus/test';
import { once } from 'node:events';
import { WebSocketServer } from 'ws';
import * as z from 'zod';
import { fakeNt } from '@/data/fake-nt';
import { updateSimulatorSettings } from './settings';
import { setLiveConnection } from '@/data/live-connection';
import { sourcesStore } from '@/data/source-store';
import { clearStringChoosers, updateStringChoosers } from '@/data/string-choosers';
import {
	connectControls,
	disconnectControls,
	setEnabled,
	setMode,
	simulatorStore,
	startSimulatorControls,
} from './connection';
import { selectModeField, startRestoringSelections } from './mode-fields';

function chooser(options: string[]) {
	updateStringChoosers('/Auto/.type', 'String Chooser');
	updateStringChoosers('/Auto/options', options);
}

test('restore the mode and available routines once on a disabled simulator', async ({ onTestFinished }) => {
	const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
	await once(server, 'listening');
	const { port } = z.object({ port: z.number() }).parse(server.address());
	const host = `ws://127.0.0.1:${port}`;
	updateSimulatorSettings({ ntUrl: host, halSimUrl: host });
	const { nt } = fakeNt();
	setLiveConnection(nt);
	const sent = vi.spyOn(nt, 'setValue');
	const events = new EventTarget();
	// oxlint-disable-next-line landmines/no-test-doubles -- Node has no window for the controls' event listeners.
	vi.stubGlobal('addEventListener', events.addEventListener.bind(events));
	onTestFinished(() => {
		disconnectControls();
		server.close();
		setLiveConnection(undefined);
		vi.unstubAllGlobals();
	});
	let data: object = { '>test': true };
	server.on('connection', (socket) => socket.send(JSON.stringify({ type: 'DriverStation', data })));
	async function reconnect(report: object) {
		data = report;
		connectControls();
		await vi.waitFor(() => expect(simulatorStore.get().status).toBe('connected'));
	}
	startRestoringSelections();
	startSimulatorControls();
	sourcesStore.set({ logs: [], live: { type: 'live', host, status: 'connected' } });
	await vi.waitFor(() => expect(simulatorStore.get().status).toBe('connected'));
	expect(simulatorStore.get().mode).toBe('test');
	setMode('practice');
	chooser(['Idle', 'Left']);
	selectModeField('/Auto', 'Left');
	await Promise.resolve();
	expect(sent).toHaveBeenCalledWith('/Auto/selected', 'Left');
	sent.mockClear();

	clearStringChoosers();
	await reconnect({ '>autonomous': false });
	expect(simulatorStore.get()).toMatchObject({ mode: 'practice', enabled: false });
	updateStringChoosers('/Auto/default', 'Left');
	chooser(['Idle']);
	await Promise.resolve();
	expect(sent).not.toHaveBeenCalled();
	chooser(['Idle', 'Left']);
	updateStringChoosers('/Auto/active', 'Idle');
	await Promise.resolve();
	expect(sent).toHaveBeenCalledExactlyOnceWith('/Auto/selected', 'Left');

	sent.mockClear();
	await reconnect({ '>robotMode': 2, '>enabled': true });
	expect(simulatorStore.get()).toMatchObject({ mode: 'teleop', enabled: true });
	setEnabled(false);
	chooser(['Idle', 'Left']);
	await Promise.resolve();
	expect(sent).not.toHaveBeenCalled();
	await reconnect({ '>robotMode': 2 });
	expect(simulatorStore.get()).toMatchObject({ mode: 'practice', enabled: false });
	await Promise.resolve();
	expect(sent).toHaveBeenCalledExactlyOnceWith('/Auto/selected', 'Left');

	// Watching a named session must leave the single controls socket available to the agent.
	const session = { name: 'physics', id: 'one', project: '/robot', ntPort: 5812, halSimPort: port };
	const closed = once([...server.clients][0]!, 'close');
	selectSession(session);
	sourcesStore.set({ logs: [], live: { type: 'live', host: sessionHost(session), status: 'connected' } });
	expect(simulatorStore.get().status).toBe('disconnected');
	await closed;
	expect(server.clients.size).toBe(0);
	await reconnect({ '>robotMode': 2 });
	expect(server.clients.size).toBe(1);
});

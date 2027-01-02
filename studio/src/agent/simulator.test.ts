/// <reference types="node" />
import * as z from 'zod';
import { once } from 'node:events';
import { WebSocketServer } from 'ws';
import { assert, expect, test, vi } from 'vite-plus/test';
import { platformCommands } from '@doglog/dashboards/agent/commands';
import { runAgentCommand } from '@/agent/registry';
import { liveItems } from '@/sidebar/source-actions';
import { sourceLabels } from '@/sidebar/source-labels';
import { runningSimulatorStore } from '@/simulator/start-simulator';
import { closeLive, disconnect, startLiveSession } from '@/data/source';
import { sourcesStore, sourceState } from '@/data/source-store';
import { requestCommands } from '@/extensions/command-requests';
import { controlsTarget } from '@/simulator/target';
import { switchRequestStore } from '@/simulator/watch-session';

test.each(['desktop', 'web'] as const)('%s accepts an explicit simulator port without a host', (platform) => {
	const input = platformCommands(platform).find(({ name }) => name === 'source_update')!.input;
	expect(input.parse({ port: 5812 })).toEqual({ port: 5812 });
	expect(input.safeParse({ port: 65536 }).success).toBe(false);
});

test('explicit simulator targets cannot be combined with other sources', async () => {
	await expect(runAgentCommand('source_update', { port: 5812, relayId: 'link' })).rejects.toThrow('Pass one');
	await expect(runAgentCommand('source_update', { host: 'localhost', url: 'https://test/log.wpilog' })).rejects.toThrow(
		'Pass one',
	);
});

test('agents probe only the requested port and extensions ask before replacing a recording', async ({
	onTestFinished,
}) => {
	// oxlint-disable-next-line landmines/no-test-doubles -- Publishing source data needs a browser frame in Node tests
	vi.stubGlobal('requestAnimationFrame', queueMicrotask);
	const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
	onTestFinished(() => {
		switchRequestStore.set(undefined);
		closeLive();
		vi.unstubAllGlobals();
		server.close();
	});
	await once(server, 'listening');
	const address = z.object({ port: z.number() }).parse(server.address());
	const target = { host: '127.0.0.1', port: address.port };
	startLiveSession('10.5.81.2');
	const data = sourceState.liveData!;
	data.addSample(data.addEntry('/Value', 'double'), 0, 1);
	await expect(runAgentCommand('source_update', target)).rejects.toThrow('current live recording');
	expect(switchRequestStore.get()).toBeUndefined();
	const pending = requestCommands({ action: 'watchSimulator', target }, { extensionId: 'test' });
	switchRequestStore.get()!.resolve(false);
	await expect(pending).rejects.toThrow('canceled');
	expect(sourceState.liveData).toBe(data);
	const url = `ws://127.0.0.1:${address.port}`;
	closeLive();
	expect((await runAgentCommand('source_update', target)).result).toMatchObject({ sources: [{ host: url }] });
	const live = sourcesStore.get().live!;
	expect(controlsTarget(live.host, url, 'ws://localhost:3300').url).toBeUndefined();
	await requestCommands({ action: 'watchSimulator', target }, { extensionId: 'test' });
	expect(sourcesStore.get().live).toBe(live);
});

function reconnectItem(items: ReturnType<typeof liveItems>) {
	const action = items.find((item) => item !== 'separator' && item.label === 'Reconnect to simulator');
	assert(action !== undefined && action !== 'separator' && 'onSelect' in action);
	return action;
}

test('reconnecting from the sidebar keeps the watched port and recording', async ({ onTestFinished }) => {
	// oxlint-disable-next-line landmines/no-test-doubles -- Publishing source data needs a browser frame in Node tests
	vi.stubGlobal('requestAnimationFrame', queueMicrotask);
	onTestFinished(() => {
		closeLive();
		vi.unstubAllGlobals();
	});
	const host = 'watch:ws://localhost:5812';
	startLiveSession(host);
	const data = sourceState.liveData!;
	data.addSample(data.addEntry('/Value', 'double'), 0, 1);
	disconnect();
	const live = sourcesStore.get().live!;
	expect(sourceLabels(live).name).toBe('localhost:5812');
	reconnectItem(liveItems(live, 'simulator', false, [])).onSelect();
	await Promise.resolve();
	expect(sourcesStore.get().live).toMatchObject({ host, status: 'reconnecting' });
	expect(sourceState.liveData).toBe(data);
});

const unavailable = STUDIO_DESKTOP ? 'Disconnect' : 'desktop app';

test('an extension cannot restart an unrelated local build while watching', ({ onTestFinished }) => {
	onTestFinished(() => {
		runningSimulatorStore.set(undefined);
		sourcesStore.set({ logs: [] });
	});
	runningSimulatorStore.set('/project');
	sourcesStore.set({ logs: [], live: { type: 'live', status: 'connected', host: 'watch:ws://localhost:5812' } });
	expect(() => requestCommands({ action: 'startSimulator' }, { extensionId: 'test' })).toThrow(unavailable);
});

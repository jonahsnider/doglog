import { expect, test, vi } from 'vite-plus/test';
import { platformCommands } from '@doglog/dashboards/agent/commands';
import { runAgentCommand } from '@/agent/registry';
import { closeLive, startLiveSession } from '@/data/source';
import { sourcesStore, sourceState } from '@/data/source-store';

test.each(['desktop', 'web'] as const)(
	'%s agents can select Relay explicitly and still connect locally',
	(platform) => {
		const input = platformCommands(platform).find(({ name }) => name === 'source_update')!.input;
		expect(input.parse({ relayId: 'link' })).toEqual({ relayId: 'link' });
		expect(input.parse({})).toEqual({});
		expect(input.safeParse({ relayId: '' }).success).toBe(false);
	},
);

test('agents cannot combine Relay with a log or connect without access', async () => {
	await expect(
		runAgentCommand('source_update', { relayId: 'link', url: 'https://example.com/log.wpilog' }),
	).rejects.toThrow('Pass one');
	await expect(runAgentCommand('source_update', { relayId: 'link' })).rejects.toThrow(/Relay|Cloud/u);
	expect(sourcesStore.get().live).toBeUndefined();
});

test('a tunable that accepts local changes is read-only through Relay', async ({ onTestFinished }) => {
	// oxlint-disable-next-line landmines/no-test-doubles -- Publishing source data needs a browser frame in Node tests
	vi.stubGlobal('requestAnimationFrame', queueMicrotask);
	onTestFinished(() => {
		closeLive();
		vi.unstubAllGlobals();
	});
	startLiveSession('10.5.81.2');
	const data = sourceState.liveData!;
	data.addSample(data.addEntry('/Tunables/kP', 'double'), 0, 0.5);
	sourcesStore.set({ logs: [], live: { type: 'live', status: 'connected', host: '10.5.81.2' } });
	expect((await runAgentCommand('tunable_list', {})).result).toMatchObject({
		tunables: [{ mutable: true, value: 0.5 }],
	});
	sourcesStore.set({ logs: [], live: { type: 'live', status: 'connected', host: 'relay:link:Practice' } });
	expect((await runAgentCommand('tunable_list', {})).result).toMatchObject({
		tunables: [{ mutable: false, value: 0.5 }],
	});
	await expect(runAgentCommand('tunable_update', { values: { '/Tunables/kP': 1 } })).rejects.toThrow('read-only');
});

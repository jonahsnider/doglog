import { expect, test, vi } from 'vite-plus/test';
import { defineBackground, studio } from './background.ts';

test('startup reads the first frame and lifecycle events preserve consecutive transitions', async () => {
	const { port1, port2 } = new MessageChannel();
	const messages: unknown[] = [];
	port1.onmessage = ({ data }) => messages.push(data);
	const observed: string[] = [];
	const stop = studio.events.on('playbackChanged', ({ data }) => {
		observed.push(data.playback);
	});
	try {
		const worker = defineBackground((initial) => {
			studio.notify(`${initial.sources.length} open, ${studio.sources.get().length} visible`);
		});
		worker.start(port2);
		const source = { type: 'log', id: 'a', name: 'First' };
		port1.postMessage({
			type: 'frame',
			catalog: { sources: [source], entries: [] },
			values: new Map(),
			histories: new Map(),
			timeline: studio.timeline.get(),
			appearance: { theme: 'dark', colors: {} },
		});
		port1.postMessage({
			type: 'initial',
			snapshot: { sources: [source, { ...source, id: 'b' }], liveConnected: false, playback: 'paused' },
		});
		for (const playback of ['playing', 'paused'])
			port1.postMessage({ type: 'lifecycle', event: 'playbackChanged', payload: { playback } });
		await vi.waitFor(() => {
			expect(observed).toEqual(['playing', 'paused']);
			expect(messages).toContainEqual({ type: 'notify', message: '2 open, 1 visible' });
		});
		expect(studio.theme.get()).toBe('dark');
	} finally {
		stop();
		port1.close();
		port2.close();
	}
});

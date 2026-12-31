import { expect, test, vi } from 'vite-plus/test';
import type { PageLocation } from './protocol.ts';

test('a page follows its location, with an event for each change after the first', async () => {
	const parent = new EventTarget();
	const child = Object.assign(new EventTarget(), { parent });
	const { port1, port2 } = new MessageChannel();
	const messages: unknown[] = [];
	port1.onmessage = ({ data }) => messages.push(data);
	vi.stubGlobal('window', child);
	try {
		const { studio, openPage, navigate } = await import('./widget.ts');
		const changes: PageLocation[] = [];
		studio.events.on('pageChanged', ({ data }) => {
			changes.push(data);
		});
		expect(studio.placement.get()).toBeUndefined();
		child.dispatchEvent(
			Object.assign(new Event('message'), { source: parent, data: { type: 'doglog:connect' }, ports: [port2] }),
		);
		const start = { type: 'page', id: 'teams', path: '/', query: {} } as const;
		const next = { id: 'teams', path: '/254', query: { tab: 'notes' } };
		port1.postMessage({ type: 'placement', placement: start });
		port1.postMessage({ type: 'placement', placement: { type: 'page', ...next } });
		await vi.waitFor(() => expect(changes).toEqual([next]));
		expect(studio.placement.get()).toEqual({ type: 'page', ...next });

		navigate('/581', { replace: true });
		openPage({ page: 'map' });
		await vi.waitFor(() =>
			expect(messages.slice(1)).toEqual([
				{ type: 'navigate', target: { path: '/581', replace: true } },
				{ type: 'openPage', target: { page: 'map' } },
			]),
		);
	} finally {
		port1.close();
		port2.close();
		vi.unstubAllGlobals();
	}
});

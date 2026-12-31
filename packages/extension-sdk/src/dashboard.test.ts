import { expect, test, vi } from 'vite-plus/test';

test('dashboard requests sent before connection receive independent replies', async () => {
	const parent = new EventTarget();
	const child = Object.assign(new EventTarget(), { parent });
	const { port1, port2 } = new MessageChannel();
	vi.stubGlobal('window', child);
	vi.stubGlobal('console', { ...console, warn: vi.fn(), error: vi.fn() });
	try {
		const { dashboard, studio } = await import('./widget.ts');
		const get = studio.dashboard({ action: 'get' });
		const close = dashboard({ action: 'close', paneId: 'graph' });
		const calls: MessagePort[] = [];
		port1.onmessage = ({ data }: MessageEvent<{ type: string; reply: MessagePort }>) => {
			if (data.type !== 'dashboard') return;
			calls.push(data.reply);
			if (calls.length === 2) {
				calls[1]!.postMessage({ error: 'Dashboard locked' });
				calls[0]!.postMessage({ dashboard: { id: 'current' } });
				for (const call of calls) call.close();
			}
		};
		child.dispatchEvent(
			Object.assign(new Event('message'), { source: parent, data: { type: 'doglog:connect' }, ports: [port2] }),
		);
		await Promise.all([
			expect(get).resolves.toEqual({ id: 'current' }),
			expect(close).rejects.toThrow('Dashboard locked'),
		]);
	} finally {
		port1.close();
		port2.close();
		vi.unstubAllGlobals();
	}
});

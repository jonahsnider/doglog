import { expect, test, vi } from 'vite-plus/test';

test('automatic handshake accepts the parent port and flushes early diagnostics and shared subscriptions', async () => {
	const parent = new EventTarget();
	const child = Object.assign(new EventTarget(), { parent });
	const { port1, port2 } = new MessageChannel();
	const messages: unknown[] = [];
	port1.onmessage = ({ data }) => messages.push(data);
	vi.stubGlobal('window', child);
	vi.stubGlobal('console', { ...console, warn: vi.fn(), error: vi.fn() });
	try {
		const { studio, seek } = await import('./widget.ts');
		console.warn('before ready');
		studio.setFieldOverlay('Shots', []);
		const shapes = [{ type: 'point' as const, center: { x: 2, y: 1 }, id: 'first' }];
		studio.setFieldOverlay('Shots', shapes);
		const clicks: unknown[] = [];
		const stop = studio.events.on('fieldOverlayClick', ({ data }) => {
			clicks.push(data);
		});
		const stopField = studio.events.on('fieldClick', ({ data }) => {
			clicks.push(data);
		});
		const stopDrag = studio.events.on('fieldOverlayDrag', ({ data }) => {
			clicks.push(data);
		});
		const entry = {
			id: 'speed',
			name: '/speed',
			metadata: {},
			kind: 'number',
			type: 'double',
			source: { type: 'log' as const, id: 'log', name: 'Log' },
		};
		const a = studio.value(entry);
		const b = studio.value(entry);
		a.get();
		b.get();
		function connect(source: EventTarget) {
			child.dispatchEvent(
				Object.assign(new Event('message'), { source, data: { type: 'doglog:connect' }, ports: [port2] }),
			);
		}
		connect(child);
		connect(parent);
		port1.postMessage({ type: 'fieldOverlayClick', click: { name: 'Shots', id: 'first' } });
		const click = { name: 'Shots', x: 3.2, y: -1 };
		const drag = { ...click, id: 'first', phase: 'move' };
		port1.postMessage({ type: 'fieldClick', click });
		port1.postMessage({ type: 'fieldOverlayDrag', drag });
		await vi.waitFor(() => expect(clicks).toEqual([{ name: 'Shots', id: 'first' }, click, drag]));
		stopField();
		stopDrag();
		stop();
		console.error('after ready');
		child.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: 'crashed' }));
		seek(1.25);
		a.dispose();
		b.dispose();
		await vi.waitFor(() =>
			expect(messages).toEqual([
				{ type: 'ready', protocol: 1 },
				{ type: 'diagnostic', level: 'warn', message: 'before ready' },
				{ type: 'fieldOverlay', name: 'Shots', shapes },
				{ type: 'watch', channel: 'value', id: 'speed', active: true },
				{ type: 'diagnostic', level: 'error', message: 'after ready' },
				{ type: 'diagnostic', level: 'fatal', message: 'crashed' },
				{ type: 'seek', time: 1.25 },
				{ type: 'watch', channel: 'value', id: 'speed', active: false },
			]),
		);
	} finally {
		port1.close();
		port2.close();
		vi.unstubAllGlobals();
	}
});

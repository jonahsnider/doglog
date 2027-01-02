import { beforeEach, expect, test, vi } from 'vite-plus/test';
import { DataSet } from '@/data/data-set';
import { sourceState, updateSources } from '@/data/source-store';
import { getHoverTime } from '@/timeline/hover';
import { getTimeline } from '@/timeline/timeline';
import { getViewRange } from '@/widgets/graph/view';
import { connectScope } from './host-scope';
import type { RendererUpdate } from './protocol';

beforeEach(() => {
	// oxlint-disable-next-line landmines/no-test-doubles -- Node has no frames
	vi.stubGlobal('requestAnimationFrame', queueMicrotask);
});

/** Connects a scope, and returns the updates it's sent up to the one that answers request `ack` */
function open(isShown: () => boolean) {
	const { port1, port2 } = new MessageChannel();
	const updates: RendererUpdate[] = [];
	const answered = new Promise<RendererUpdate[]>((resolve) => {
		port2.addEventListener('message', ({ data }: MessageEvent<RendererUpdate>) => {
			updates.push(data);
			if (data.cursor?.ack === 5) {
				resolve(updates);
			}
		});
	});
	port2.start();
	let scope: ReturnType<typeof connectScope>;
	const closed = new Promise<void>((resolve) => {
		scope = connectScope(port1, 'example', isShown, resolve);
	});
	return { scope: scope!, port: port2, updates, answered, closed };
}

test("ignores requests that aren't valid, and answers the next valid one", async () => {
	const { scope, port, answered } = open(() => true);
	const timeline = getTimeline();
	const view = getViewRange();
	for (const request of [
		{ type: 'seek', time: 'soon', sequence: 6 },
		{ type: 'seek', time: Number.NaN, sequence: 7 },
		{ type: 'view', range: { start: 5, end: 1 }, sequence: 8 },
		{ type: 'setSettings', sequence: 9 },
		{ type: 'watch', source: 'missing', name: '/speed', active: true },
		undefined,
	]) {
		port.postMessage(request);
	}
	port.postMessage({ type: 'hover', time: undefined, sequence: 5 });
	const updates = await answered;
	expect(getTimeline()).toEqual(timeline);
	expect(getViewRange()).toEqual(view);
	expect(updates.some(({ histories }) => histories !== undefined)).toBe(false);
	scope.dispose();
});

test('sends a hidden frame everything it missed once it shows', async () => {
	let shown = false;
	const { scope, port, answered } = open(() => shown);
	port.postMessage({ type: 'hover', time: undefined, sequence: 5 });
	const received = new Promise((resolve) => {
		const { port1, port2 } = new MessageChannel();
		port1.addEventListener('message', resolve);
		port1.start();
		port2.postMessage(undefined);
	});
	await received;
	shown = true;
	scope.schedule();
	const updates = await answered;
	expect(updates).toHaveLength(1);
	expect(updates[0]).toMatchObject({ settings: {}, sources: [] });
	scope.dispose();
});

test('a scope that closes stops changing Studio and being sent updates', async () => {
	const { port, closed } = open(() => true);
	port.postMessage({ type: 'hover', time: 3, sequence: 1 });
	port.postMessage({ type: 'close' });
	port.postMessage({ type: 'hover', time: 4, sequence: 2 });
	await closed;
	expect(getHoverTime()).toBeUndefined();
});

/** Opens a log with one sample. Its ID is the same each time. */
function openLog(value: number): void {
	const data = new DataSet(() => {});
	data.addSample(data.addEntry('/speed', 'double'), 0, value);
	sourceState.logData.set('log-1', data);
	updateSources({ logs: [{ type: 'log', id: 'log-1', fileName: 'match.wpilog', status: 'loaded' }] });
}

function closeLog(): void {
	sourceState.logData.delete('log-1');
	updateSources({ logs: [] });
}

test('only sends a log that closed and opened again once its entries are watched again', async () => {
	const { scope, port, answered } = open(() => true);
	const received = historyReceived(port);
	openLog(1);
	port.postMessage({ type: 'watch', source: 'log-1', name: '/speed', active: true });
	await received;
	closeLog();
	scope.schedule();
	await Promise.resolve();
	openLog(2);
	port.postMessage({ type: 'hover', time: undefined, sequence: 5 });
	const updates = await answered;
	expect(updates.filter(({ histories }) => histories)).toHaveLength(1);
	scope.dispose();
	closeLog();
});

/** Resolves once the port gets a history */
function historyReceived(port: MessagePort): Promise<void> {
	return new Promise((resolve) => {
		port.addEventListener('message', ({ data }: MessageEvent<RendererUpdate>) => {
			if (data.histories) {
				resolve();
			}
		});
	});
}

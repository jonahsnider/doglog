// oxlint-disable landmines/no-test-doubles -- Playback uses browser timers without a DOM in these tests
import { getViewRange, zoomTime, setTimeWindow, resetView } from '@/widgets/graph/view';
import { expect, test, vi } from 'vite-plus/test';
import { DataSet } from '@/data/data-set';
import { setVisibleData } from '@/data/data-store';
import { sourcesStore } from '@/data/source-store';
import { getCursorTime, resetTimeline } from '@/timeline/timeline';
import { playbackControls } from './ios-playback';

test('a paused live cursor keeps its time while the range grows, then seeks against the new range', ({
	onTestFinished,
}) => {
	vi.useFakeTimers();
	vi.stubGlobal('window', globalThis);
	const source = { type: 'live', host: 'robot.local', status: 'connected' } as const;
	sourcesStore.set({ logs: [], live: source });
	resetTimeline(source);
	const controls = playbackControls();
	onTestFinished(() => {
		sourcesStore.set({ logs: [] });
		setVisibleData([]);
		resetTimeline(undefined);
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	const updates: object[] = [];
	onTestFinished(
		controls.watchPlayback((state) => {
			updates.push(state);
		}),
	);
	const data = new DataSet(() => {});
	data.extendTimeRange(0, 2_000_000);
	setVisibleData([data], true);
	expect(updates.at(-1)).toMatchObject({ percent: 100, following: true, live: true, playing: true });

	setTimeWindow(3_000_000);
	data.extendTimeRange(0, 3_200_000);
	setVisibleData([data], true);
	expect(getViewRange()).toEqual({ start: 200_000, end: 3_200_000 });
	vi.advanceTimersByTime(200);
	controls.seekPercent(62.5);
	setTimeWindow(1_000_000);
	expect(getViewRange()).toEqual({ start: 1_500_000, end: 2_500_000 });
	data.extendTimeRange(0, 4_000_000);
	setVisibleData([data], true);
	vi.advanceTimersByTime(200);
	expect(updates.at(-1)).toMatchObject({
		duration: '0:04.00',
		elapsed: '0:02.00',
		percent: 50,
		following: false,
		playing: false,
	});
	controls.seekPercent(25);
	expect(getCursorTime()).toBe(1_000_000);
	controls.goLive();
	expect(getViewRange()).toEqual({ start: 3_000_000, end: 4_000_000 });
	expect(getCursorTime()).toBe(4_000_000);
	expect(updates.at(-1)).toMatchObject({ percent: 100, following: true });
	controls.togglePlayback();
	data.extendTimeRange(0, 6_000_000);
	setVisibleData([data], true);
	expect(getViewRange()).toEqual({ start: 3_000_000, end: 4_000_000 });
	controls.goLive();
	data.extendTimeRange(0, 45_000_000);
	setVisibleData([data], true);
	resetView();
	expect(getViewRange()).toEqual({ start: 15_000_000, end: 45_000_000 });
	sourcesStore.set({ logs: [], live: { ...source, status: 'disconnected' } });
	// A stopped session at its last sample replays like a log.
	vi.stubGlobal('requestAnimationFrame', () => 1);
	vi.stubGlobal('cancelAnimationFrame', () => {});
	controls.togglePlayback();
	expect(getCursorTime()).toBe(0);
	controls.pausePlayback();
});

test('graph presets center on the cursor, stay inside the log and reset without moving the cursor', ({
	onTestFinished,
}) => {
	vi.stubGlobal('window', globalThis);
	const source = { type: 'log', id: 'rpm', fileName: 'rpm.wpilog', status: 'loaded' } as const;
	sourcesStore.set({ logs: [source] });
	resetTimeline(source);
	const data = new DataSet(() => {});
	data.extendTimeRange(0, 60_000_000);
	setVisibleData([data]);
	const controls = playbackControls();
	onTestFinished(() => {
		resetView();
		sourcesStore.set({ logs: [] });
		setVisibleData([]);
		resetTimeline(undefined);
		vi.unstubAllGlobals();
	});
	const updates: object[] = [];
	onTestFinished(
		controls.watchPlayback((state) => {
			updates.push(state);
		}),
	);
	controls.seekPercent(50);
	expect(updates.at(-1)).toMatchObject({ elapsed: '0:30.00', percent: 50 });
	setTimeWindow(5_000_000);
	expect(getViewRange()).toEqual({ start: 27_500_000, end: 32_500_000 });
	// Both pinch samples use the original span and keep the anchor a quarter of the way across.
	const original = getViewRange();
	zoomTime(28_750_000, 0.5, original);
	zoomTime(28_750_000, 0.25, original);
	expect(getViewRange()).toEqual({ start: 28_437_500, end: 29_687_500 });
	expect(getCursorTime()).toBe(30_000_000);
	setTimeWindow(5_000_000);
	controls.seekPercent(100);
	expect(getViewRange()).toEqual({ start: 55_000_000, end: 60_000_000 });
	resetView();
	expect(getViewRange()).toEqual({ start: 0, end: 60_000_000 });
	expect(getCursorTime()).toBe(60_000_000);
});

test('the scrub preview uses log time and the new mode at a shared boundary', ({ onTestFinished }) => {
	vi.stubGlobal('window', globalThis);
	const source = { type: 'log', id: 'match', fileName: 'match.wpilog', status: 'loaded' } as const;
	sourcesStore.set({ logs: [source] });
	resetTimeline(source);
	const data = new DataSet(() => {});
	const enabled = data.addEntry('/DS:enabled', 'boolean');
	const auto = data.addEntry('/DS:autonomous', 'boolean');
	const group = data.addEntry('/Alerts/.type', 'string');
	const warnings = data.addEntry('/Alerts/warnings', 'string[]');
	data.addSample(enabled, 0, true);
	data.addSample(auto, 0, true);
	data.addSample(auto, 5_000_000, false);
	data.addSample(group, 0, 'Alerts');
	data.addSample(warnings, 3_000_000, ['Low voltage']);
	data.extendTimeRange(0, 10_000_000);
	setVisibleData([data]);
	const controls = playbackControls();
	onTestFinished(() => {
		sourcesStore.set({ logs: [] });
		setVisibleData([]);
		resetTimeline(undefined);
		vi.unstubAllGlobals();
	});
	onTestFinished(controls.watchPlayback(() => {}));
	expect(controls.seekPercent(50)).toMatchObject({
		elapsed: '0:05.00',
		items: [
			{ label: 'Teleop', range: '0:05.00 – 0:10.00', progress: '0:00.00 / 0:05.00' },
			{ kind: 'warning', label: 'Low voltage', progress: '0:02.00 / 0:07.00' },
		],
	});
});

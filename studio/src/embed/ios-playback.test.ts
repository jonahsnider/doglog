// oxlint-disable landmines/no-test-doubles -- Playback uses browser timers without a DOM in these tests
import { getViewRange, zoomTime, resetView } from '@/widgets/graph/view';
import { expect, test, vi } from 'vite-plus/test';
import { DataSet } from '@/data/data-set';
import { setVisibleData } from '@/data/data-store';
import { sourcesStore } from '@/data/source-store';
import { createTimeScale } from '@/timeline/scale';
import { getCursorTime, resetTimeline, setStopped } from '@/timeline/timeline';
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
		setStopped(false);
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
	// The track keeps room for 30 seconds
	expect(updates.at(-1)).toMatchObject({ following: true, live: true, playing: true });
	expect(updates.at(-1)).toHaveProperty('percent', expect.closeTo(20 / 3));
	expect(updates.at(-1)).toHaveProperty('end', expect.closeTo(20 / 3));

	zoomTime(1_000_000, 0.5);
	data.extendTimeRange(0, 3_200_000);
	setVisibleData([data], true);
	expect(getViewRange()).toEqual({ start: 2_200_000, end: 3_200_000 });
	vi.advanceTimersByTime(200);
	controls.seekPercent(20 / 3);
	expect(getViewRange()).toEqual({ start: 1_500_000, end: 2_500_000 });
	data.extendTimeRange(0, 4_000_000);
	setVisibleData([data], true);
	vi.advanceTimersByTime(200);
	expect(updates.at(-1)).toMatchObject({
		duration: '0:04.00',
		elapsed: '0:02.00',
		following: false,
		playing: false,
	});
	controls.seekPercent(10 / 3);
	expect(getCursorTime()).toBeCloseTo(1_000_000);
	controls.goLive();
	expect(getViewRange()).toEqual({ start: 3_000_000, end: 4_000_000 });
	expect(getCursorTime()).toBe(4_000_000);
	expect(updates.at(-1)).toMatchObject({ following: true });
	expect(updates.at(-1)).toHaveProperty('percent', expect.closeTo(40 / 3));
	controls.togglePlayback();
	data.extendTimeRange(0, 6_000_000);
	setVisibleData([data], true);
	expect(getViewRange()).toEqual({ start: 3_000_000, end: 4_000_000 });
	controls.goLive();
	data.extendTimeRange(0, 45_000_000);
	setVisibleData([data], true);
	resetView();
	expect(getViewRange()).toEqual({ start: 15_000_000, end: 45_000_000 });
	sourcesStore.set({ logs: [], live: { ...source, status: 'reconnecting' } });
	expect(updates.at(-1)).toMatchObject({ live: false, percent: 100 });
	sourcesStore.set({ logs: [], live: source });
	expect(updates.at(-1)).toMatchObject({ live: true, playing: true, percent: 100 });
	sourcesStore.set({ logs: [], live: { ...source, status: 'disconnected' } });
	expect(updates.at(-1)).toMatchObject({ live: false, playing: false, percent: 100 });
	// Playing a stopped session at its last sample stays there
	setStopped(true);
	controls.togglePlayback();
	expect(getCursorTime()).toBe(45_000_000);
	expect(updates.at(-1)).toMatchObject({ live: false, playing: false, percent: 100 });
	vi.stubGlobal('requestAnimationFrame', () => 1);
	vi.stubGlobal('cancelAnimationFrame', () => {});
	controls.seekPercent(50);
	controls.togglePlayback();
	expect(updates.at(-1)).toMatchObject({ live: false, playing: true, percent: 50 });
	controls.pausePlayback();
});

test('pinch zoom stays anchored, follows seeks and resets without moving the cursor', ({ onTestFinished }) => {
	vi.useFakeTimers();
	onTestFinished(() => {
		vi.useRealTimers();
	});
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
	zoomTime(30_000_000, 0.5);
	vi.advanceTimersByTime(150);
	expect(updates.at(-1)).toMatchObject({ viewStart: 25, viewEnd: 75, percent: 50 });
	zoomTime(30_000_000, 1 / 6);
	expect(getViewRange()).toEqual({ start: 27_500_000, end: 32_500_000 });
	// Both pinch samples use the original span and keep the anchor a quarter of the way across.
	const original = getViewRange();
	zoomTime(28_750_000, 0.5, original);
	zoomTime(28_750_000, 0.25, original);
	expect(getViewRange()).toEqual({ start: 28_437_500, end: 29_687_500 });
	expect(getCursorTime()).toBe(30_000_000);
	zoomTime(30_000_000, 4);
	controls.seekPercent(100);
	expect(getViewRange()).toEqual({ start: 55_000_000, end: 60_000_000 });
	resetView();
	vi.advanceTimersByTime(150);
	expect(updates.at(-1)).toMatchObject({ viewStart: 0, viewEnd: 100, percent: 100 });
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
	const errors = data.addEntry('/Alerts/errors', 'string[]');
	const warnings = data.addEntry('/Alerts/warnings', 'string[]');
	data.addSample(enabled, 0, true);
	data.addSample(auto, 0, true);
	data.addSample(auto, 5_000_000, false);
	data.addSample(group, 0, 'Alerts');
	data.addSample(errors, 2_000_000, ['Arm fault']);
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
	const updates: object[] = [];
	onTestFinished(
		controls.watchPlayback((state) => {
			updates.push(state);
		}),
	);
	expect(updates[0]).toMatchObject({
		hasModes: true,
		marks: [
			{ kind: 'auto', start: 0, end: 50 },
			{ kind: 'teleop', start: 50, end: 100 },
			{ kind: 'warning', start: 30, end: 100 },
			{ kind: 'error', start: 20, end: 100 },
		],
	});
	expect(controls.seekPercent(50)).toMatchObject({
		elapsed: '0:05.00',
		items: [
			{ label: 'Teleop', range: '0:05.00 – 0:10.00', progress: '0:00.00 / 0:05.00' },
			{ kind: 'error', label: 'Arm fault', progress: '0:03.00 / 0:08.00' },
			{ kind: 'warning', label: 'Low voltage', progress: '0:02.00 / 0:07.00' },
		],
	});
});

test('the zoom indicator and robot modes share the compressed playback scale', ({ onTestFinished }) => {
	vi.useFakeTimers();
	vi.stubGlobal('window', globalThis);
	const source = { type: 'log', id: 'idle', fileName: 'idle.wpilog', status: 'loaded' } as const;
	sourcesStore.set({ logs: [source] });
	resetTimeline(source);
	const data = new DataSet(() => {});
	const enabled = data.addEntry('/DS:enabled', 'boolean');
	data.addSample(enabled, 0, false);
	data.addSample(enabled, 30_000_000, true);
	data.extendTimeRange(0, 60_000_000);
	setVisibleData([data]);
	const controls = playbackControls();
	const updates: object[] = [];
	const stop = controls.watchPlayback((state) => {
		updates.push(state);
	});
	onTestFinished(() => {
		stop();
		resetView();
		sourcesStore.set({ logs: [] });
		setVisibleData([]);
		resetTimeline(undefined);
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});
	zoomTime(60_000_000, 0.5);
	vi.advanceTimersByTime(150);
	const { toPercent } = createTimeScale(0, 60_000_000, [{ start: 2_000_000, end: 28_000_000 }]);
	const start = toPercent(30_000_000);
	expect(updates[0]).toMatchObject({
		marks: [
			{ start, end: 100 },
			{ kind: 'compressed', start: toPercent(2_000_000), end: toPercent(28_000_000) },
		],
	});
	expect(updates.at(-1)).toMatchObject({ viewStart: start, viewEnd: 100 });
	expect(controls.seekPercent(start)).toMatchObject({ elapsed: '0:30.00' });
});

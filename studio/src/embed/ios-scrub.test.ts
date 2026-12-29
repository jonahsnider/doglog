// oxlint-disable landmines/no-test-doubles -- Playback uses browser timers without a DOM in these tests
import { resetView } from '@/widgets/graph/view';
import { expect, test, vi } from 'vite-plus/test';
import { DataSet } from '@/data/data-set';
import { createDataSet, flushData, setVisibleData } from '@/data/data-store';
import type { UnreadEnd } from '@/data/log-source';
import { sourceState, sourcesStore, updateSources } from '@/data/source-store';
import { getCursorTime, resetTimeline } from '@/timeline/timeline';
import { playbackControls } from './ios-playback';
import { sourceOffsets } from './ios-source-offset';

/** Two logs on one clock, with `Q12` on top starting 4 seconds after `Q13` */
function openLogs(onTestFinished: (callback: () => void) => void, unread?: UnreadEnd) {
	vi.stubGlobal('window', globalThis);
	const top = { type: 'log', id: 'q12', fileName: 'Q12.wpilog', status: 'loaded', ...(unread && { unread }) } as const;
	sourcesStore.set({ logs: [top, { type: 'log', id: 'q13', fileName: 'Q13.wpilog', status: 'loaded' }] });
	resetTimeline(top);
	const first = new DataSet(() => {});
	const second = new DataSet(() => {});
	first.extendTimeRange(4_000_000, 10_000_000);
	second.extendTimeRange(0, 10_000_000);
	const controls = playbackControls();
	const updates: object[] = [];
	onTestFinished(() => {
		sourcesStore.set({ logs: [] });
		setVisibleData([]);
		resetTimeline(undefined);
		vi.unstubAllGlobals();
	});
	return {
		first,
		controls,
		updates,
		show: () => {
			setVisibleData([first, second]);
			onTestFinished(
				controls.watchPlayback((state) => {
					updates.push(state);
				}),
			);
		},
	};
}

test('times count from the earliest visible start, and typed times use the same clock', ({ onTestFinished }) => {
	const { controls, updates, show } = openLogs(onTestFinished);
	show();
	expect(updates[0]).toMatchObject({ duration: '0:10.00', elapsed: '0:04.00', percent: 40 });
	expect(controls.seekPercent(0)).toMatchObject({ elapsed: '0:00.00', source: 'Q12.wpilog' });
	expect(controls.seekPercent(65)).toMatchObject({ elapsed: '0:06.50' });
	expect(updates.at(-1)).toMatchObject({ elapsed: '0:06.50' });
	expect(controls.goToTime('0:05.5')).toBeNull();
	expect(getCursorTime()).toBe(5_500_000);
	expect(controls.goToTime('soon')).toBe('Enter a time, ex. 1:05.50');
	expect(getCursorTime()).toBe(5_500_000);
});

test('the scrub preview lists five alerts and finds ones shorter than a touch', ({ onTestFinished }) => {
	const { first, controls, show } = openLogs(onTestFinished);
	first.addSample(first.addEntry('/Alerts/.type', 'string'), 4_000_000, 'Alerts');
	const errors = first.addEntry('/Alerts/errors', 'string[]');
	first.addSample(errors, 5_000_000, ['A', 'B', 'C', 'D', 'E', 'F']);
	first.addSample(errors, 5_010_000, []);
	show();
	expect(controls.seekPercent(51)).toMatchObject({ items: [] });
	expect(controls.seekPercent(51, 2)).toMatchObject({
		more: 1,
		items: ['A', 'B', 'C', 'D', 'E'].map((label) => ({ label, range: '0:05.00 – 0:05.01', progress: '0:00.01' })),
	});
});

test('a section start is exact after its percent is rounded', ({ onTestFinished }) => {
	const { first, controls, updates, show } = openLogs(onTestFinished);
	const enabled = first.addEntry('/DS:enabled', 'boolean');
	first.addSample(enabled, 4_000_000, false);
	first.addSample(enabled, 7_333_333, true);
	show();
	expect(updates[0]).toMatchObject({ sections: [40, expect.closeTo(73.33333)] });
	expect(controls.seekPercent(Math.fround(73.33333))).toMatchObject({ items: [{ label: 'Teleop' }] });
	expect(getCursorTime()).toBe(7_333_333);
});

test('the unreadable end of a log takes its estimated length and seeks to the end of the data', ({
	onTestFinished,
}) => {
	const { controls, updates, show } = openLogs(onTestFinished, { percent: 66, duration: 30_000_000, after: 6_000_000 });
	show();
	expect(updates[0]).toMatchObject({
		duration: '0:10.00',
		end: 25,
		marks: [{ kind: 'unread', start: 25, end: 100 }],
	});
	expect(controls.seekPercent(60)).toMatchObject({
		elapsed: '0:10.00',
		items: [
			{ label: 'Couldn’t be read', progress: 'estimated 0:30', range: 'The last 66% of the file, after 0:10.00' },
		],
	});
	expect(getCursorTime()).toBe(10_000_000);
	expect(updates.at(-1)).toMatchObject({ percent: 25, elapsed: '0:10.00' });
});

test('touching the empty part of a short live track goes to the newest sample', ({ onTestFinished }) => {
	vi.stubGlobal('window', globalThis);
	const source = { type: 'live', host: 'robot.local', status: 'connected' } as const;
	sourcesStore.set({ logs: [], live: source });
	resetTimeline(source);
	const data = new DataSet(() => {});
	data.extendTimeRange(0, 10_000_000);
	setVisibleData([data], true);
	const controls = playbackControls();
	onTestFinished(() => {
		resetView();
		sourcesStore.set({ logs: [] });
		setVisibleData([]);
		resetTimeline(undefined);
		vi.unstubAllGlobals();
	});
	onTestFinished(controls.watchPlayback(() => {}));
	controls.seekPercent(10);
	expect(getCursorTime()).toBeCloseTo(3_000_000);
	expect(controls.seekPercent(80)).toMatchObject({ elapsed: '0:10.00' });
	expect(getCursorTime()).toBe(10_000_000);
});

test('a typed offset moves a log until it is cleared, and the time base has none', ({ onTestFinished }) => {
	vi.stubGlobal('requestAnimationFrame', queueMicrotask);
	onTestFinished(() => {
		updateSources({ logs: [] });
		sourceState.logData.clear();
		vi.unstubAllGlobals();
	});
	for (const [id, start] of [
		['q12', 0],
		['q13', 5_000_000],
	] as const) {
		const data = createDataSet();
		data.addSample(data.addEntry('/speed', 'double'), start, 1);
		data.extendTimeRange(start, start + 10_000_000);
		flushData();
		sourceState.logData.set(id, data);
	}
	updateSources({
		logs: ['q12', 'q13'].map((id) => ({ type: 'log', id, fileName: `${id}.wpilog`, status: 'loaded' })),
	});
	flushData();
	const offsets = sourceOffsets((id) => sourcesStore.get().logs.find((log) => log.id === id));
	expect(() => offsets.sourceOffset('q12')).toThrow('no longer has a time offset');
	offsets.setSourceOffset('q13', '');
	expect(offsets.sourceOffset('q13')).toEqual({ value: '', automatic: '-0:05.00' });
	expect(offsets.setSourceOffset('q13', '-4.2')).toBeNull();
	expect(offsets.sourceOffset('q13')).toEqual({ value: '-0:04.20', automatic: '-0:05.00' });
	expect(sourceState.logData.get('q13')!.timeRange).toEqual({ start: 800_000, end: 10_800_000 });
	expect(offsets.setSourceOffset('q13', 'later')).toContain('Enter an offset');
	expect(offsets.sourceOffset('q13').value).toBe('-0:04.20');
	offsets.setSourceOffset('q13', ' ');
	expect(offsets.sourceOffset('q13').value).toBe('');
	expect(sourceState.logData.get('q13')!.timeRange).toEqual({ start: 0, end: 10_000_000 });
});

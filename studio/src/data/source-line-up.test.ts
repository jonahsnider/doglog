import { expect, test, vi } from 'vite-plus/test';
import { DataSet } from '@/data/data-set';
import { flushData, getTimeRange } from '@/data/data-store';
import { closeLive } from '@/data/source';
import { sourceState, updateSources } from '@/data/source-store';
import { adoptLive } from '@/data/source-transfer';
import { getModePeriods } from '@/timeline/events';
import { getTimeline, seek, togglePlayback } from '@/timeline/timeline';
import { resetView } from '@/widgets/graph/view';

test('a log supplies the timeline until the first live sample arrives', ({ onTestFinished }) => {
	// oxlint-disable-next-line landmines/no-test-doubles -- Publishing source data needs a browser frame in Node tests
	vi.stubGlobal('requestAnimationFrame', queueMicrotask);
	onTestFinished(() => {
		closeLive();
		resetView();
		sourceState.logData.delete('reference');
		updateSources({ logs: [] });
		vi.unstubAllGlobals();
	});
	adoptLive({
		live: { type: 'live', host: 'localhost', status: 'connecting' },
		data: new DataSet(() => {}).toTransfer(),
	});
	const log = new DataSet(() => {});
	const enabled = log.addEntry('/DS:enabled', 'boolean');
	log.addSample(enabled, 0, false);
	log.addSample(enabled, 10_000_000, true);
	log.addSample(enabled, 30_000_000, false);
	sourceState.logData.set('reference', log);
	updateSources({ logs: [{ type: 'log', id: 'reference', fileName: 'reference.wpilog', status: 'loaded' }] });

	expect(getTimeline()).toMatchObject({ live: false, playback: 'paused' });
	expect(getModePeriods(getTimeRange()!)).toContainEqual({ start: 10_000_000, end: 30_000_000, mode: 'teleop' });
	const live = sourceState.liveData!;
	live.addSample(live.addEntry('/speed', 'double'), 100_000_000, 1);
	flushData();

	expect(getTimeline()).toMatchObject({ live: true, playback: 'following', time: 100_000_000 });
	expect(log.offset).toBe(100_000_000);
	closeLive();
	expect(getTimeline()).toMatchObject({ live: false, playback: 'paused' });
});

test('a stopped live session stays at its last sample, and follows again once it reconnects', ({ onTestFinished }) => {
	// oxlint-disable landmines/no-test-doubles -- Playback and publishing source data need browser frames in Node tests
	const frames: FrameRequestCallback[] = [];
	vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
	vi.stubGlobal('cancelAnimationFrame', () => {});
	// oxlint-enable landmines/no-test-doubles
	onTestFinished(() => {
		closeLive();
		resetView();
		vi.unstubAllGlobals();
	});
	const data = new DataSet(() => {});
	data.addSample(data.addEntry('/speed', 'double'), 0, 1);
	data.extendTimeRange(0, 10_000_000);
	const live = { type: 'live', host: 'localhost', status: 'reconnecting' } as const;
	adoptLive({ live, data: data.toTransfer() });
	expect(getTimeline()).toMatchObject({ playback: 'following', time: 10_000_000 });

	// While the connection drops for a moment, the user can still pause and resume following
	togglePlayback();
	expect(getTimeline()).toMatchObject({ playback: 'paused', time: 10_000_000 });
	togglePlayback();
	expect(getTimeline()).toMatchObject({ playback: 'following', time: 10_000_000 });

	updateSources({ live: { ...live, status: 'disconnected' } });
	togglePlayback();
	expect(getTimeline()).toMatchObject({ playback: 'following', stopped: true, time: 10_000_000 });
	seek(9_999_000);
	togglePlayback();
	expect(getTimeline()).toMatchObject({ playback: 'playing', time: 9_999_000 });
	frames.at(-1)!(performance.now() + 1000);
	expect(getTimeline()).toMatchObject({ playback: 'following', time: 10_000_000 });

	updateSources({ live });
	sourceState.liveData!.extendTimeRange(0, 12_000_000);
	flushData();
	expect(getTimeline()).toMatchObject({ playback: 'following', stopped: false });
});

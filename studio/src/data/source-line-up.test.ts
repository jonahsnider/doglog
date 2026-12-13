import { expect, test, vi } from 'vite-plus/test';
import { DataSet } from '@/data/data-set';
import { flushData, getTimeRange } from '@/data/data-store';
import { closeLive } from '@/data/source';
import { sourceState, updateSources } from '@/data/source-store';
import { adoptLive } from '@/data/source-transfer';
import { getModePeriods } from '@/timeline/events';
import { getTimeline } from '@/timeline/timeline';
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

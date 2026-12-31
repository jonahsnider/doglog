import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { DataSet } from '@/data/data-set';
import { setVisibleData } from '@/data/data-store';
import { getCursorTime } from '@/timeline/timeline';
import { getViewRange, panTime, resetView } from '@/widgets/graph/view';
import type { RendererUpdate, ScopeRequest } from '../protocol';
import { createSync } from './sync';

beforeEach(() => {
	// oxlint-disable-next-line landmines/no-test-doubles -- Node has no frames
	vi.stubGlobal('requestAnimationFrame', queueMicrotask);
	const data = new DataSet(() => {});
	const entry = data.addEntry('/speed', 'double');
	data.addSample(entry, 0, 0);
	data.addSample(entry, 60_000_000, 1);
	setVisibleData([data], true);
});

afterEach(() => {
	resetView();
	setVisibleData([]);
});

const following: RendererUpdate['cursor'] = {
	ack: 0,
	timeline: { time: 60_000_000, playback: 'following', speed: 1, playbackRate: 1, live: true },
	view: { start: 30_000_000, end: 60_000_000 },
	hover: undefined,
};

test('a widget with its own range keeps it while live data is followed', () => {
	const requests: ScopeRequest[] = [];
	const sync = createSync((request) => void requests.push(request), false, true);
	const onVisibleRangeChange = vi.fn<(range: { start: number; end: number }) => void>();
	sync.setLocal({ visibleRange: { start: 10, end: 20 }, onVisibleRangeChange });
	sync.receive(following);
	expect(getViewRange()).toEqual({ start: 10_000_000, end: 20_000_000 });
	expect(getCursorTime()).toBe(60_000_000);

	panTime(getViewRange()!, -5_000_000);
	expect(onVisibleRangeChange).toHaveBeenCalledWith({ start: 5, end: 15 });
	// Studio keeps following
	expect(requests).toEqual([]);
	sync.dispose();
});

test("a widget without its own range shows Studio's newest data", () => {
	const sync = createSync(() => {}, false, false);
	sync.receive(following);
	expect(getViewRange()).toEqual({ start: 30_000_000, end: 60_000_000 });
	sync.dispose();
});

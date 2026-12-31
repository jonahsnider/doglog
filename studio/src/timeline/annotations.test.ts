import { getVisibleEntries, replayLiveHistory, setVisibleData } from '@/data/data-store';
import { expect, test } from 'vite-plus/test';
import { DataSet } from '@/data/data-set';
import { annotationGroups, annotationKey, annotationSpans, createAnnotations, timelineAnnotation } from './annotations';

test('annotations follow their source clock and visibility as the timeline moves', () => {
	const data = new DataSet(() => {});
	const other = new DataSet(() => {});
	const producer = createAnnotations({ id: 'analysis', name: 'Analysis' });
	const range = { start: 5_000_000, end: 12_000_000 };
	const sources = new Map([
		[data, 'One'],
		[other, 'Two'],
	]);
	const spans = () => annotationSpans(annotationGroups.get(), new Set(), sources, range);
	try {
		data.shift(500_000);
		producer.set(
			data,
			'Shots',
			[
				{ start: 1, label: 'Shot' },
				{ start: 1, end: 2, label: 'Recovery' },
			],
			range.start,
		);
		data.shift(2_000_000);
		expect(spans()).toMatchObject([
			{ source: 'One', start: 8_000_000, end: 8_000_000 },
			{ source: 'One', start: 8_000_000, end: 9_000_000 },
		]);
		range.start = 8_500_000;
		expect(spans()).toMatchObject([{ start: 8_500_000, end: 9_000_000 }]);
		sources.delete(data);
		expect(spans()).toEqual([]);
	} finally {
		producer.dispose();
	}
});

test('group replacement and removal are per producer, visibility is per extension', () => {
	const data = new DataSet(() => {});
	const sources = new Map([[data, 'One']]);
	const first = createAnnotations({ id: 'analysis', name: 'Analysis' });
	const second = createAnnotations({ id: 'analysis', name: 'Analysis' });
	const third = createAnnotations({ id: 'other', name: 'Analysis' });
	const labels = (hidden = new Set<string>()) =>
		annotationSpans(annotationGroups.get(), hidden, sources, { start: 0, end: 2_000_000 })
			.map((item) => item.label)
			.toSorted();
	try {
		first.set(data, 'Shots', [{ label: 'Old', start: 1 }], 0);
		second.set(data, 'Shots', [{ label: 'Second', start: 1 }], 0);
		third.set(data, 'Shots', [{ label: 'Third', start: 1 }], 0);
		first.set(data, 'Shots', [{ label: 'First', start: 1 }], 0);
		expect(labels()).toEqual(['First', 'Second', 'Third']);
		expect(labels(new Set([annotationKey('analysis', 'Shots')]))).toEqual(['Third']);
		first.set(data, 'Shots', [], 0);
		expect(labels()).toEqual(['Second', 'Third']);
		second.dispose(new Set());
		expect(labels()).toEqual(['Third']);
	} finally {
		first.dispose();
		second.dispose();
		third.dispose();
	}
});

test('rejects invalid time ranges and arbitrary styles', () => {
	const shot = { label: 'Shot', start: 1 };
	expect(timelineAnnotation.safeParse({ ...shot, color: '#123abc' }).success).toBe(true);
	for (const patch of [{ end: 0 }, { start: Infinity }, { label: ' ' }, { color: 'url(example)' }]) {
		expect(timelineAnnotation.safeParse({ ...shot, ...patch }).success).toBe(false);
	}
});

test('live replay keeps source markers alongside annotations from a replay processor', () => {
	const live = new DataSet(() => {});
	setVisibleData([live], true);
	const resume = replayLiveHistory();
	const producer = createAnnotations({ id: 'analysis', name: 'Analysis' });
	try {
		const replay = getVisibleEntries()[0]!.data;
		expect(replay).not.toBe(live);
		producer.set(live, 'Widget', [{ label: 'Start', start: 0 }], 0);
		producer.set(replay, 'Processor', [{ label: 'Stop', start: 1 }], 0);
		const spans = annotationSpans(annotationGroups.get(), new Set(), new Map([[live, 'Live']]), { start: 0, end: 1e6 });
		expect(spans.map((item) => item.label)).toEqual(['Start', 'Stop']);
	} finally {
		producer.dispose();
		resume();
		setVisibleData([]);
	}
});

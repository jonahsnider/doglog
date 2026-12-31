import { expect, test } from 'vite-plus/test';
import { append, inRange } from './history.ts';
import { receive, snapshot, watch } from './client.ts';
import { studio, createAtom } from './widget.ts';
import type { Entry, Frame, Source } from './protocol.ts';

test('live columns preserve older snapshots and pick the last duplicate at or before a time', () => {
	const first = append(undefined, { timestamps: [1, 2], values: ['a', 'b'] });
	const next = append(first, { timestamps: [2], values: ['c'] });
	const last = append(next, { timestamps: [4], values: ['d'] });
	expect(first.values).toEqual(['a', 'b']);
	expect(next.valueAt(2)).toBe('c');
	expect(last.valueAt(0)).toBeUndefined();
	const selected = inRange(last, { start: 2, end: 2 });
	expect(selected?.timestamps).toEqual([2, 2]);
	expect(selected?.values).toEqual(['b', 'c']);
	expect(inRange(last, { start: 3, end: 3 })?.length).toBe(0);
	expect(inRange(next, { start: 1.5, end: 3 })?.valueAt(1)).toBeUndefined();
	expect(Object.isFrozen(first.values)).toBe(true);
	expect(last.valueAt(3)).toBe('c');
	expect(last.valueAt(4)).toBe('d');
	expect(last.timestamps).toEqual([1, 2, 2, 4]);
	expect(last.values).toEqual(['a', 'b', 'c', 'd']);
});

test('derived atoms see a coherent cursor and values across sources and binding changes', () => {
	const sources = ['first', 'second'].map((id) => ({ id, name: id, type: 'log' as const }));
	const entries: Entry[] = sources.map((source) => ({
		id: source.id,
		name: '/rpm',
		type: 'double',
		kind: 'number',
		metadata: {},
		source,
	}));
	const frame: Frame = {
		type: 'frame',
		timeline: { ...snapshot.get().timeline, time: 1 },
		catalog: { entries, sources },
		config: { bindings: { speed: ['second'] }, options: {}, state: '{"metric":true}' },
		values: new Map(),
		histories: new Map(),
	};
	receive(frame);
	const primary = studio.value<number>('/rpm');
	const bound = studio.value<number>(studio.binding('speed'));
	const samples = studio.samples<number>(studio.entry('/rpm', 'second'));
	const combined = createAtom(() => [
		studio.timeline.get().time,
		primary.get(),
		bound.get(),
		samples.get()?.valueAt(2),
	]);
	const frames: unknown[] = [];
	const listener = combined.subscribe((data) => frames.push(data));
	receive({
		...frame,
		timeline: { ...frame.timeline, time: 2 },
		values: new Map([
			['first', 10],
			['second', 20],
		]),
		histories: new Map([['second', { reset: true, timestamps: [1, 2], values: [15, 20] }]]),
	});
	expect(frames).toEqual([[2, 10, 20, 20]]);
	expect(snapshot.get().state).toEqual({ metric: true });
	receive({
		...frame,
		config: { bindings: { speed: ['first'] }, options: {}, state: undefined },
		values: new Map([
			['first', 5],
			['second', 15],
		]),
	});
	expect(combined.get()).toEqual([1, 5, 5, 20]);
	listener.unsubscribe();
	primary.dispose();
	bound.dispose();
	samples.dispose();
});

test('timeline updates retain watched data and discard late samples after the last reader leaves', () => {
	const source: Source = { id: 'match', type: 'log', name: 'Q1' };
	const entry = { id: 'a', name: '/A', source, type: 'double', kind: 'number', metadata: {} };
	const frame: Frame = { type: 'frame', timeline: snapshot.get().timeline, values: new Map(), histories: new Map() };
	const stop = watch('samples', entry.id);
	const stopValue = watch('value', entry.id);
	const second = watch('value', entry.id);
	const delta = { reset: true, timestamps: [1], values: [2] };
	receive({
		...frame,
		catalog: { sources: [source], entries: [entry] },
		values: new Map([[entry.id, 2]]),
		histories: new Map([[entry.id, delta]]),
	});
	stopValue?.();
	receive({ ...frame, timeline: { ...frame.timeline, time: 1 } });
	expect(snapshot.get().values.get(entry.id)).toBe(2);
	expect(snapshot.get().histories.get(entry.id)?.valueAt(1)).toBe(2);
	stop?.();
	second?.();
	receive({ ...frame, histories: new Map([[entry.id, delta]]) });
	expect(snapshot.get().histories.size).toBe(0);
	expect(snapshot.get().values.size).toBe(0);
});

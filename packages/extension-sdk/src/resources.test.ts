import { expect, test } from 'vite-plus/test';
import { receive, snapshot } from './client.ts';
import type { Entry, Source } from './protocol.ts';
import { entryRef, resolveResource, sourceRef, sourceTime, type SourceResourceRef } from './resources.ts';
import { studio } from './widget.ts';

const recording = (id: string, file?: string): SourceResourceRef => ({
	type: 'source',
	kind: 'recording',
	id,
	...(file && { cloud: { run: 'run', file } }),
});
const entry = (source: Source): Entry => ({
	id: `${source.id}/rpm`,
	name: '/rpm',
	// Logged types can be any string
	type: 'entry',
	kind: 'raw',
	metadata: {},
	source,
});
const catalog = (...sources: Source[]) => ({ sources, entries: sources.map(entry) });

test('a saved reference finds the same recording in a later window, not another file with its name', () => {
	const before: Source = { id: 'a', name: 'Q12.wpilog', type: 'log', ref: recording('contents') };
	const saved = JSON.parse(JSON.stringify(entryRef(entry(before))));
	const collision: Source = { id: 'b', name: 'Q12.wpilog', type: 'log', ref: recording('other') };
	const renamed: Source = { id: 'c', name: 'final.wpilog', type: 'log', ref: recording('contents') };

	expect(resolveResource(catalog(collision), saved)).toBeUndefined();
	expect(resolveResource(catalog(collision, renamed), saved)).toMatchObject({ source: { id: 'c' } });
});

test('a stored file with other contents is not the recording', () => {
	const open: Source = { id: 'a', name: 'Q12.wpilog', type: 'log', ref: recording('replaced', 'file') };
	expect(resolveResource(catalog(open), recording('original', 'file'))).toBeUndefined();
	expect(resolveResource(catalog(open), recording('replaced'))).toBe(open);
});

test('sessions resolve until their source closes, including after a log is identified', () => {
	const loading: Source = {
		id: 'a',
		name: 'Q12.wpilog',
		type: 'log',
		ref: { type: 'source', kind: 'session', id: 'a' },
	};
	const loaded: Source = { ...loading, ref: recording('contents') };
	expect(resolveResource(catalog(loaded), sourceRef(loading))).toBe(loaded);

	const live = (id: string): Source => ({
		id: 'live',
		name: 'Live',
		type: 'live',
		ref: { type: 'source', kind: 'session', id },
	});
	expect(resolveResource(catalog(live('second')), sourceRef(live('first')))).toBeUndefined();
	expect(resolveResource(catalog(live('second')), { type: 'source', kind: 'session', id: 'live' })).toBeUndefined();
	// Versions of Studio that don't send references
	expect(sourceRef({ id: 'a', name: 'Q12.wpilog', type: 'log' })).toEqual({ type: 'source', kind: 'session', id: 'a' });
});

test('references work wherever entries and sources do, without falling back to the primary source', () => {
	const primary: Source = { id: 'a', name: 'a', type: 'log', ref: recording('a') };
	const second: Source = { id: 'b', name: 'b', type: 'log', ref: recording('b') };
	receive({
		type: 'frame',
		timeline: { ...snapshot.get().timeline, sourceStarts: { a: 0, b: 5 } },
		catalog: catalog(primary, second),
		values: new Map(),
		histories: new Map(),
	});
	const ref = entryRef(entry(second));
	expect(studio.entry(ref).get()?.id).toBe('b/rpm');
	expect(studio.entry('/rpm', ref.source).get()?.id).toBe('b/rpm');
	expect(studio.entries(ref.source).get()).toHaveLength(1);
	expect(studio.resources.resolve(ref)?.source.name).toBe('b');
	expect(studio.entry('/rpm', recording('closed')).get()).toBeUndefined();
	expect(studio.entries(recording('closed')).get()).toEqual([]);
	expect(sourceTime(snapshot.get().timeline, second, 12)).toBe(7);

	const value = studio.value<number>(ref);
	const { unsubscribe } = value.subscribe(() => {});
	receive({ type: 'frame', timeline: snapshot.get().timeline, values: new Map([['b/rpm', 42]]), histories: new Map() });
	expect(value.get()).toBe(42);
	unsubscribe();
	value.dispose();
});

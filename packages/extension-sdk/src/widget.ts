import { useSelector } from '@tanstack/react-store';
import { createAtom, type ReadonlyAtom } from '@tanstack/store';
import { useEffect, useMemo } from 'react';
import { initialize, send, snapshot, watch } from './client.ts';
import { inRange, type Samples } from './history.ts';
import type { Entry, Option, Source, TimeRange } from './protocol.ts';
export { createAtom, type ReadonlyAtom } from '@tanstack/store';
export type { Samples } from './history.ts';
export type { Entry, Source, TimeRange, Theme, Timeline, Option } from './protocol.ts';
export type * from './wpilib.ts';

if (typeof window !== 'undefined' && window.parent !== window) initialize();

type Snapshot = ReturnType<typeof snapshot.get>;
type SourceRef = Source | string;
type EntryRef = Entry | string | undefined;
function entries({ catalog }: Pick<Snapshot, 'catalog'>, source?: SourceRef) {
	const id = typeof source === 'string' ? source : (source?.id ?? catalog.sources[0]?.id);
	return catalog.entries.filter((entry) => entry.source.id === id);
}
function resolve(data: Snapshot, entry: EntryRef, source?: SourceRef) {
	if (typeof entry !== 'string') return entry;
	const id = typeof source === 'string' ? source : (source?.id ?? data.catalog.sources[0]?.id);
	return id === undefined ? undefined : data.bySource.get(id)?.get(entry);
}
function bindings(data: Pick<Snapshot, 'config' | 'byId'>, name: string) {
	const ids = Object.hasOwn(data.config.bindings, name) ? data.config.bindings[name] : undefined;
	return ids?.flatMap((id) => data.byId.get(id) ?? []) ?? [];
}
export function useSources() {
	return useSelector(snapshot, (s) => s.catalog.sources);
}
export function useEntries(source?: SourceRef) {
	const catalog = useSelector(snapshot, (s) => s.catalog);
	return useMemo(() => entries({ catalog }, source), [catalog, source]);
}
export function useEntry(name: string, source?: SourceRef) {
	return useSelector(snapshot, (s) => resolve(s, name, source));
}
export function useBindings(name: string) {
	const config = useSelector(snapshot, (s) => s.config);
	const byId = useSelector(snapshot, (s) => s.byId);
	return useMemo(() => bindings({ config, byId }, name), [config, byId, name]);
}
export function useBinding(name: string) {
	return useBindings(name)[0];
}
function useWatch(entry: EntryRef, channel: 'value' | 'samples') {
	const id = useSelector(snapshot, (s) => resolve(s, entry)?.id);
	useEffect(() => watch(channel, id), [channel, id]);
	return id;
}
export function useValue<T = unknown>(entry: EntryRef) {
	const id = useWatch(entry, 'value');
	return useSelector(snapshot, (s) => (id === undefined ? undefined : (s.values.get(id) as T | undefined)));
}
export function useSamples<T = unknown>(entry: EntryRef, range?: TimeRange) {
	const id = useWatch(entry, 'samples');
	const samples = useSelector(snapshot, (s) =>
		id === undefined ? undefined : (s.histories.get(id) as Samples<T> | undefined),
	);
	const start = range?.start,
		end = range?.end;
	return useMemo(
		() => inRange(samples, start === undefined || end === undefined ? undefined : { start, end }),
		[samples, start, end],
	);
}
export function useValueAt<T = unknown>(entry: EntryRef, time: number | undefined) {
	const samples = useSamples<T>(entry);
	return time === undefined ? undefined : samples?.valueAt(time);
}
export function useOption<T extends Option = Option>(id: string) {
	const value = useSelector(snapshot, (s) =>
		Object.hasOwn(s.config.options, id) ? (s.config.options[id] as T) : undefined,
	);
	return [value, (next: T | undefined) => send({ type: 'option', id, value: next })] as const;
}
export function useWidgetState<T>(initial: T) {
	const value = useSelector(snapshot, (s) => (s.state === undefined ? initial : (s.state as T)));
	return [value, (next: T) => send({ type: 'state', json: JSON.stringify(next) })] as const;
}
export function useTheme() {
	return useSelector(snapshot, (s) => s.theme);
}
export function useTimeline() {
	return useSelector(snapshot, (s) => s.timeline);
}
export function useCursorTime() {
	return useSelector(snapshot, (s) => s.timeline.time);
}
export function useHoverTime() {
	return useSelector(snapshot, (s) => s.timeline.hover);
}
export function useVisibleRange() {
	return useSelector(snapshot, (s) => s.timeline.visibleRange);
}
export function usePlaybackSpeed() {
	return useSelector(snapshot, (s) => s.timeline.speed);
}

export function seek(time: number) {
	send({ type: 'seek', time });
}
export function setHoverTime(time: number | undefined) {
	send({ type: 'hover', time });
}
export function setVisibleRange(range: TimeRange | undefined) {
	send({ type: 'view', range });
}
export function setPlaybackSpeed(speed: number) {
	send({ type: 'speed', speed });
}
export function play() {
	send({ type: 'play' });
}
export function pause() {
	send({ type: 'pause' });
}
export function goLive() {
	send({ type: 'follow' });
}

type Selection = EntryRef | ReadonlyAtom<EntryRef>;
function observe<T>(entry: Selection, channel: 'value' | 'samples', read: (data: Snapshot, id: string) => T) {
	let current: string | undefined;
	let disposed = false;
	let release: (() => void) | undefined;
	const atom = createAtom(() => {
		if (disposed) return undefined;
		const data = snapshot.get();
		const ref = typeof entry === 'object' && 'get' in entry ? entry.get() : entry;
		const id = resolve(data, ref)?.id;
		if (current !== id) {
			current = id;
			release?.();
			release = watch(channel, id);
		}
		return id === undefined ? undefined : read(data, id);
	});
	return Object.assign(atom, {
		dispose: () => {
			disposed = true;
			release?.();
			release = undefined;
			current = undefined;
		},
	});
}
const catalogAtom = createAtom(() => snapshot.get().catalog);
const configAtom = createAtom(() => snapshot.get().config);
const entriesById = createAtom(() => snapshot.get().byId);
function selectedBindings(name: string) {
	return bindings({ config: configAtom.get(), byId: entriesById.get() }, name);
}
export const studio = {
	sources: createAtom(() => catalogAtom.get().sources),
	entries: (source?: SourceRef) => createAtom(() => entries({ catalog: catalogAtom.get() }, source)),
	entry: (name: string, source?: SourceRef) => createAtom(() => resolve(snapshot.get(), name, source)),
	binding: (name: string) => createAtom(() => selectedBindings(name)[0]),
	bindings: (name: string) => createAtom(() => selectedBindings(name)),
	value: <T = unknown>(entry: Selection) => observe(entry, 'value', (data, id) => data.values.get(id) as T | undefined),
	samples: <T = unknown>(entry: Selection, range?: TimeRange) => {
		const samples = observe(entry, 'samples', (data, id) => data.histories.get(id) as Samples<T> | undefined);
		return range
			? Object.assign(
					createAtom(() => inRange(samples.get(), range)),
					{ dispose: samples.dispose },
				)
			: samples;
	},
	timeline: createAtom(() => snapshot.get().timeline),
	theme: createAtom(() => snapshot.get().theme),
	seek,
	setHoverTime,
	setVisibleRange,
	setPlaybackSpeed,
	play,
	pause,
	goLive,
};

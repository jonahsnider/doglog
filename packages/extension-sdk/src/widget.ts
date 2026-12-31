import { useSelector } from '@tanstack/react-store';
import { useEffect, useMemo } from 'react';
import { initialize, send, snapshot, watch } from './client.ts';
import { inRange, type Samples } from './history.ts';
import type { Option, TimeRange } from './protocol.ts';
import type { EntryResourceRef } from './resources.ts';
import { studio, setDashboardVariable } from './reactive.ts';
import { resolve, type EntryRef, type SourceRef } from './selection.ts';
export * from './reactive.ts';
if (typeof window !== 'undefined' && window.parent !== window) initialize();

export function useSources() {
	return useSelector(studio.sources);
}
export function useEntries(source?: SourceRef) {
	return useSelector(useMemo(() => studio.entries(source), [source]));
}
export function useEntry(entry: string | EntryResourceRef, source?: SourceRef) {
	return useSelector(snapshot, (s) => resolve(s, entry, source));
}
export function useBindings(name: string) {
	return useSelector(useMemo(() => studio.bindings(name), [name]));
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
export function useDashboardVariable<T = unknown>(name: string, options?: { persist?: boolean }) {
	const value = useSelector(snapshot, (s) => s.variables.get(name) as T | undefined);
	return [value, (next: T | undefined) => setDashboardVariable(name, next, options)] as const;
}
export function useWidgetState<T>(initial: T) {
	const value = useSelector(snapshot, (s) => (s.state === undefined ? initial : (s.state as T)));
	return [value, (next: T) => send({ type: 'state', json: JSON.stringify(next) })] as const;
}
/** The robots from projects on this device and in the user's team. `undefined` until Studio reads them. */
export function useRobots() {
	return useSelector(studio.robots);
}
/** Where Studio shows this widget. `undefined` until Studio connects. */
export function usePlacement() {
	return useSelector(studio.placement);
}
export function useTheme() {
	return useSelector(studio.theme);
}
export function useTimeline() {
	return useSelector(studio.timeline);
}
export function useCursorTime() {
	return useSelector(studio.timeline, (timeline) => timeline.time);
}
export function useHoverTime() {
	return useSelector(studio.timeline, (timeline) => timeline.hover);
}
export function useVisibleRange() {
	return useSelector(studio.timeline, (timeline) => timeline.visibleRange);
}
export function usePlaybackSpeed() {
	return useSelector(studio.timeline, (timeline) => timeline.speed);
}

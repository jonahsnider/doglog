import { createAtom, type ReadonlyAtom } from '@tanstack/store';
import {
	startSimulator,
	watchSimulator,
	commands,
	intents,
	loadRobotModel,
	resources,
	robots,
	storage,
	dashboard,
	events,
	send,
	snapshot,
	watch,
} from './client.ts';
import { inRange, type Samples } from './history.ts';
import type { FieldShape, NotifyOptions, PageTarget, TimelineAnnotation, TimeRange } from './protocol.ts';
export { createAtom, type ReadonlyAtom } from '@tanstack/store';
export type { Samples } from './history.ts';
export { events };
export type {
	FieldDefinition,
	FieldShape,
	FieldPoint,
	FieldClick,
	FieldOverlayClick,
	FieldOverlayDrag,
	Entry,
	NotifyOptions,
	PageLocation,
	PageTarget,
	Placement,
	Source,
	TimeRange,
	Theme,
	Timeline,
	TimelineAnnotation,
	Option,
} from './protocol.ts';
import type { EntryResourceRef } from './resources.ts';
export type * from './wpilib.ts';
export type { Dashboard, DashboardLayout, DashboardRequest } from './dashboard.ts';
export type { NodePath, PartLimits, PartMotion, RobotInfo, RobotModel, RobotPart, RobotTransform } from './robots.ts';
export { startSimulator, watchSimulator, commands, dashboard, intents, loadRobotModel, resources, storage };
export * from './resources.ts';
export type { ExtensionStorage, Json } from './storage.ts';
export type {
	AmbiguousIntentError,
	CommandInfo,
	CommandVariation,
	CustomIntent,
	Intent,
	IntentOptions,
	RunIntentOptions,
	StudioCommands,
	StudioIntents,
	VisualizeOptions,
} from './intents.ts';

import { bindings, entries, resolve, sourceId, type EntryRef, type SourceRef } from './selection.ts';
type Snapshot = ReturnType<typeof snapshot.get>;
export function setDashboardVariable(name: string, value: unknown, options?: { persist?: boolean }) {
	send({ type: 'variable', name, json: JSON.stringify(value), persist: options?.persist ?? false });
}
export function seek(time: number) {
	send({ type: 'seek', time });
}
export function setHoverTime(time: number | undefined) {
	send({ type: 'hover', time });
}
export function setFieldOverlay(name: string, shapes: readonly FieldShape[]) {
	send({ type: 'fieldOverlay', name, shapes });
}
export function setAnnotations(group: string, items: readonly TimelineAnnotation[], source?: SourceRef) {
	const id = sourceId(snapshot.get().catalog, source);
	if (id !== undefined) send({ type: 'annotations', group, items, source: id });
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
export function notify(message: string, options?: NotifyOptions) {
	send({ type: 'notify', message, action: options?.action });
}
/** Opens one of this extension's pages. `replace` overwrites the current history entry. */
export function openPage(target: PageTarget & { replace?: boolean }) {
	send({ type: 'openPage', target });
}
/** Moves within the page showing this widget. Has no effect in a dashboard pane or background worker. */
export function navigate(path: string, options?: { query?: Readonly<Record<string, string>>; replace?: boolean }) {
	send({ type: 'navigate', target: { ...options, path } });
}
export const studio = {
	notify,
	openPage,
	navigate,
	placement: createAtom(() => snapshot.get().placement),
	storage,
	resources,
	startSimulator,
	watchSimulator,
	commands,
	intents,
	/** The robots from projects on this device and in the user's team. `undefined` until Studio reads them. */
	robots,
	/** Loads a robot's model, or the model of a part that has its own */
	loadRobotModel,
	dashboard,
	dashboardVariable: <T = unknown>(name: string) =>
		createAtom(() => snapshot.get().variables.get(name) as T | undefined),
	setDashboardVariable,
	sources: createAtom(() => catalogAtom.get().sources),
	entries: (source?: SourceRef) => createAtom(() => entries({ catalog: catalogAtom.get() }, source)),
	entry: (entry: string | EntryResourceRef, source?: SourceRef) =>
		createAtom(() => resolve(snapshot.get(), entry, source)),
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
	setAnnotations,
	setFieldOverlay,
	events,
	setVisibleRange,
	setPlaybackSpeed,
	play,
	pause,
	goLive,
};

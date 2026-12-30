// oxlint-disable max-lines -- Binding edits and their saved config share the same invariants.
import * as z from 'zod';
import type { EntryInfo } from '../data/entry-kind.ts';
import { createId } from '../lib/random-id.ts';
import { findPane, type PaneNode, setPaneWidget, type Widget } from '../panes/layout.ts';
import type { PartEntry, RobotParts } from '../three/robot-parts.ts';
import {
	configBindings,
	isListedBinding,
	isStrayPart,
	listedOwner,
	widgetParts,
	withoutStrayParts,
} from './config-bindings.ts';
import { canGhost } from './field/roles.ts';
import { initialOptions, withInitialOptions } from './options.ts';
import {
	acceptsEntry,
	canConnect,
	type RoleOption,
	type SourceTag,
	type WidgetBinding,
	type WidgetDefinition,
} from './widget-definition.ts';

const cameraFov = z.number().min(1).max(179).optional().catch(undefined);
export const bindingSchema = z.object({
	/** Tells apart bindings of the same entry, which can be bound more than once */
	id: z.string(),
	/** Entries are bound by name so dashboards work with any source */
	name: z.string(),
	/** A role the user picked, the widget infers one otherwise. Kept when it doesn't fit the entry, in case it fits again. */
	role: z.string().optional(),
	hidden: z.literal(true).optional(),
	/** Drawn see-through on the field. Ghost robots are saved with the `ghost` role instead, see `setBindingGhost()`. */
	ghost: z.literal(true).optional().catch(undefined),
	/** Index of the color picked from the legend, the widget picks one otherwise, see `seriesColor()` */
	color: z.int().nonnegative().optional().catch(undefined),
	/** IDs of the bindings connected to this one from the legend, see `connectBindings()` */
	sources: z.array(z.string()).optional(),
	/** The robot picked to draw the binding as, ex. a field robot's robot project, the widget picks one otherwise */
	robot: z.string().optional(),
	camera: z.object({ name: z.string().optional(), fov: cameraFov }).optional().catch(undefined),
	/** The name of the only source to draw the entry from, ex. `qual12.wpilog` or `Live`, every visible source otherwise */
	pin: z.string().optional(),
});

export type Binding = z.infer<typeof bindingSchema>;

export const maxWidgetEntries = 30;
export function entryLimit(type: string) {
	if (type === 'tuning') {
		return Infinity;
	}
	return type === 'value' ? 1 : maxWidgetEntries;
}
export function widgetEntryLimitMessage(type: string) {
	return type === 'value' ? 'Value can show only one entry.' : `A widget can have up to ${maxWidgetEntries} entries.`;
}

export class WidgetEntryLimitError extends Error {
	constructor(type: string) {
		super(widgetEntryLimitMessage(type));
	}
}

/**
 * Validates a widget's saved config (`Widget.config`), invalid configs have no bound entries. `removed` has the IDs of
 * bindings listed from the robot's config that the user removed, see `configBindings()`.
 */
const configSchema = z
	.object({ bindings: z.array(bindingSchema).catch([]), removed: z.array(z.string()).catch([]).default([]) })
	.catch({ bindings: [], removed: [] });

function createBinding(name: string): Binding {
	return { id: createId(), name };
}

/**
 * A widget's saved bindings, then the config bindings in their config's order, as the user changed them, so they don't
 * change which roles the user's bindings infer, ex. the field's first pose being a robot
 */
function withConfigBindings(
	saved: readonly Binding[],
	listed: readonly Binding[],
	removed: readonly string[],
): Binding[] {
	const savedById = new Map(saved.map((binding) => [binding.id, binding]));
	const listedIds = new Set(listed.map(({ id }) => id));
	const removedIds = new Set(removed);
	return [
		...saved.filter(({ id }) => !listedIds.has(id)),
		...listed.filter(({ id }) => !removedIds.has(id)).map((binding) => savedById.get(binding.id) ?? binding),
	];
}

/**
 * The widget's bindings, including the ones it lists from its robot's config, see `configBindings()`. Pass
 * `robotParts` from `useRobotParts()` in components, so they're listed again when they change.
 */
export function widgetBindings(widget: Widget | undefined, robotParts?: RobotParts): Binding[] {
	const { bindings, removed } = configSchema.parse(widget?.config);
	return withConfigBindings(bindings, configBindings(widget, bindings, robotParts), removed);
}

/**
 * The widget's bindings, and the ones listed from its robots' configs that the user removed, to restore them. Field
 * parts are only listed for robots, which are found in the widget's `resolved` bindings, see `isStrayPart()`.
 */
export function restorableBindings(
	widget: Widget | undefined,
	resolved: readonly Pick<WidgetBinding, 'id' | 'role'>[],
): Binding[] {
	const { bindings, removed } = configSchema.parse(widget?.config);
	const ids = new Set(removed);
	return [...widgetBindings(widget), ...configBindings(widget, bindings).filter(({ id }) => ids.has(id))].filter(
		({ id }) => !isStrayPart(id, resolved),
	);
}

/** How many entries count toward a widget's limit: the ones the user bound, not the ones listed from robot configs */
export function boundEntryCount(bindings: readonly Pick<Binding, 'id'>[]): number {
	return bindings.filter(({ id }) => !isListedBinding(id)).length;
}

const sortedJson = (binding: Binding) =>
	JSON.stringify(Object.entries(binding).toSorted(([a], [b]) => a.localeCompare(b)));

/** The rest of a widget's config, ex. its options, without its removed config bindings */
const configWithoutRemoved = (widget: Widget) =>
	Object.fromEntries(
		Object.entries(z.record(z.string(), z.unknown()).catch({}).parse(widget.config)).filter(
			([key]) => key !== 'removed',
		),
	);

/** A new widget of a type, bound to `entryNames` or the type's default entries, with `options` picked */
export function createWidget(
	type: Pick<WidgetDefinition, 'id' | 'defaultEntryNames'>,
	entryNames: readonly string[] = type.defaultEntryNames ?? [],
	options: Readonly<Record<string, string>> = {},
): Widget {
	if (entryNames.length > entryLimit(type.id)) {
		throw new WidgetEntryLimitError(type.id);
	}
	const bindings = entryNames.map((name) => createBinding(name));
	return { type: type.id, config: Object.keys(options).length > 0 ? { bindings, options } : { bindings } };
}

function updateBindings(
	layout: PaneNode,
	paneId: string,
	update: (bindings: Binding[]) => readonly Binding[],
): PaneNode {
	const widget = findPane(layout, paneId)?.widget;
	if (widget === undefined) {
		return layout;
	}

	const { bindings: saved, removed } = configSchema.parse(widget.config);
	const listed = configBindings(widget, saved);
	const bindings = withConfigBindings(saved, listed, removed);
	const updated = update(bindings);
	if (updated === bindings) {
		return layout;
	}
	// Existing widgets over the limit can still be edited, just not enlarged.
	const count = boundEntryCount(updated);
	if (count > entryLimit(widget.type) && count > boundEntryCount(bindings)) {
		throw new WidgetEntryLimitError(widget.type);
	}
	// A field robot's parts are removed with it
	const ownIds = new Set(updated.map(({ id }) => id));
	const isOrphan = (id: string) => {
		const owner = listedOwner(id);
		return owner !== undefined && !ownIds.has(owner);
	};
	const next = updated.filter(({ id }) => !isOrphan(id));
	// Only what the user changed about config bindings is saved, and the ones they removed
	const listedById = new Map(listed.map((binding) => [binding.id, binding]));
	const nextIds = new Set(next.map(({ id }) => id));
	const changed = withoutStaleSources(next).filter((binding) => {
		const original = listedById.get(binding.id);
		return original === undefined || sortedJson(binding) !== sortedJson(original);
	});
	const nextRemoved = [
		...removed.filter((id) => !nextIds.has(id) && !isOrphan(id)),
		...bindings.flatMap(({ id }) => (listedById.has(id) && !nextIds.has(id) && !isOrphan(id) ? [id] : [])),
	];
	return setPaneWidget(layout, paneId, {
		...widget,
		config: {
			...configWithoutRemoved(widget),
			bindings: changed,
			...(nextRemoved.length > 0 && { removed: nextRemoved }),
		},
	});
}

/**
 * The bindings a widget shows, see `resolveBindings()`, with the parts of its robots, without parts listed for field
 * bindings that aren't robots, see `withoutStrayParts()`
 */
export function resolveWidgetBindings<E extends EntryInfo>(
	type: WidgetDefinition<E>,
	widget: Widget | undefined,
	bindings: readonly Binding[],
	entryOf: (name: string) => E | undefined,
	sources?: readonly BindingSource<E>[],
	robotParts?: RobotParts,
	lastEntryType?: (binding: Binding) => EntryInfo | undefined,
): WidgetBinding<E>[] {
	return withoutStrayParts(
		resolveBindings(type, bindings, entryOf, sources, widgetParts(widget, bindings, robotParts), lastEntryType),
	);
}

/** Parts available when adding entries. Only resolved robot poses count, since an unassigned role can also be a point or path. */
export function fieldEntryParts<E extends EntryInfo>(
	type: WidgetDefinition<E>,
	widget: Widget | undefined,
	entryOf: (name: string) => E | undefined,
	robotParts?: RobotParts,
	sources?: readonly BindingSource<E>[],
): readonly PartEntry[] | undefined {
	if (type.id !== 'field') {
		return undefined;
	}
	const saved = widgetBindings(widget, robotParts);
	const bindings = resolveWidgetBindings(type, widget, saved, entryOf, sources, robotParts);
	const robots = new Set(bindings.filter((binding) => binding.role?.id === 'robot').map((binding) => binding.id));
	return widgetParts(
		widget,
		saved.filter((binding) => robots.has(binding.id)),
		robotParts,
	);
}

/** Connections to bindings that were removed or moved to another widget are removed with them */
function withoutStaleSources(bindings: readonly Binding[]): Binding[] {
	const ids = new Set(bindings.map((binding) => binding.id));
	return bindings.map((binding) => {
		const { sources, ...rest } = binding;
		const kept = sources?.filter((id) => ids.has(id));
		return kept !== undefined && kept.length > 0 ? { ...rest, sources: kept } : rest;
	});
}

/** The new names in an entry browser selection or group, in the order they'll be bound */
export function unboundEntryNames(bindings: readonly Pick<Binding, 'name'>[], names: readonly string[]): string[] {
	const bound = new Set(bindings.map((binding) => binding.name));
	return [...new Set(names)].filter((name) => !bound.has(name));
}

/**
 * Bind the entries a pane's widget doesn't show yet, ex. when an entry is added from the entry browser, where adding it
 * twice is more likely a double-click than on purpose. Returns `layout` itself when they're all bound already.
 */
export function addEntries(layout: PaneNode, paneId: string, names: readonly string[]): PaneNode {
	return updateBindings(layout, paneId, (bindings) => {
		const added = unboundEntryNames(bindings, names);
		return added.length === 0 ? bindings : [...bindings, ...added.map((name) => createBinding(name))];
	});
}

/** Bind exactly these entries, like the entry picker's checkboxes: new ones go last, every binding of the others is removed */
export function setBoundEntries(layout: PaneNode, paneId: string, names: readonly string[]): PaneNode {
	const kept = new Set(names);
	// Decide what's new before removing robots, or their parts would be added back as standalone bindings.
	return updateBindings(layout, paneId, (bindings) => [
		...bindings.filter((binding) => kept.has(binding.name)),
		...unboundEntryNames(bindings, names).map(createBinding),
	]);
}

export function removeBinding(layout: PaneNode, paneId: string, bindingId: string): PaneNode {
	return updateBindings(layout, paneId, (bindings) => bindings.filter((binding) => binding.id !== bindingId));
}

/** Bind `binding` again where it was in `previous`, an earlier copy of the pane's bindings, ex. to undo removing it */
export function restoreBinding(
	layout: PaneNode,
	paneId: string,
	binding: Binding,
	previous: readonly Binding[],
): PaneNode {
	const position = (id: string) => previous.findIndex((other) => other.id === id);
	return updateBindings(layout, paneId, (bindings) => {
		const next = bindings.findIndex((other) => position(other.id) > position(binding.id));
		return next === -1 ? [...bindings, binding] : bindings.toSpliced(next, 0, binding);
	});
}

/** The field's roles for robots, which already say whether it's a ghost */
const isRobotRole = (role: string | undefined) => role === 'robot' || role === 'ghost';

export function setBindingRole(layout: PaneNode, paneId: string, bindingId: string, role: string): PaneNode {
	return updateBindings(layout, paneId, (bindings) =>
		bindings.map((binding) => {
			if (binding.id !== bindingId) {
				return binding;
			}
			const { ghost, ...rest } = binding;
			return { ...rest, role, ...(ghost && !isRobotRole(role) && { ghost }) };
		}),
	);
}

/**
 * Draw a field binding see-through or not. `role` is the one it's shown with, since robots save it as their role, so
 * Studio versions from before other bindings could be ghosts still draw them.
 */
export function setBindingGhost(
	layout: PaneNode,
	paneId: string,
	bindingId: string,
	role: string | undefined,
	ghost: boolean,
): PaneNode {
	return updateBindings(layout, paneId, (bindings) =>
		bindings.map((binding) => {
			if (binding.id !== bindingId) {
				return binding;
			}
			const { ghost: _, ...rest } = binding;
			if (isRobotRole(role)) {
				return { ...rest, role: ghost ? 'ghost' : 'robot' };
			}
			return ghost ? { ...rest, ghost } : rest;
		}),
	);
}

/** Pick a binding's series color, robot, camera settings, or the source it's pinned to */
export function setBindingPick<K extends 'color' | 'robot' | 'camera' | 'pin'>(
	layout: PaneNode,
	paneId: string,
	bindingId: string,
	key: K,
	value: Binding[K],
): PaneNode {
	return updateBindings(layout, paneId, (bindings) =>
		bindings.map((binding) => (binding.id === bindingId ? { ...binding, [key]: value } : binding)),
	);
}

/** Connect `sourceId` to `targetId`, unless they're the same binding or already connected either way */
export function connectBindings(layout: PaneNode, paneId: string, sourceId: string, targetId: string): PaneNode {
	const bindings = widgetBindings(findPane(layout, paneId)?.widget);
	const connected = (from: string, to: string) =>
		bindings.find((binding) => binding.id === to)?.sources?.includes(from) === true;
	if (sourceId === targetId || connected(sourceId, targetId) || connected(targetId, sourceId)) {
		return layout;
	}
	return updateBindings(layout, paneId, (current) =>
		current.map((binding) =>
			binding.id === targetId ? { ...binding, sources: [...(binding.sources ?? []), sourceId] } : binding,
		),
	);
}

export function disconnectBindings(layout: PaneNode, paneId: string, sourceId: string, targetId: string): PaneNode {
	return updateBindings(layout, paneId, (bindings) =>
		bindings.map((binding) =>
			binding.id === targetId ? { ...binding, sources: binding.sources?.filter((id) => id !== sourceId) } : binding,
		),
	);
}

/** Ex. `Ghost robot` or `Ghost point` */
export function ghostLabel({ id, label }: RoleOption, ghost: boolean | undefined): string {
	return ghost === true ? `Ghost ${id === 'ghost' ? 'robot' : label.toLowerCase()}` : label;
}

/** Copies of an entry are told apart by their roles, ex. `/Drive/Pose (Ghost robot)` */
export function bindingLabel({ name, roleLabel }: Pick<WidgetBinding, 'name' | 'roleLabel'>): string {
	return roleLabel === undefined ? name : `${name} (${roleLabel})`;
}

export function toggleBindingHidden(layout: PaneNode, paneId: string, bindingId: string): PaneNode {
	return updateBindings(layout, paneId, (bindings) =>
		bindings.map((binding) => {
			if (binding.id !== bindingId) {
				return binding;
			}
			const { hidden, ...shown } = binding;
			return hidden ? shown : { ...binding, hidden: true };
		}),
	);
}

export function appendBinding(layout: PaneNode, paneId: string, name: string) {
	const binding = createBinding(name);
	return { layout: updateBindings(layout, paneId, (bindings) => [...bindings, binding]), binding };
}

/** Where a dragged entry is dropped: a pane's widget, optionally onto one of its bindings to take that binding's position */
export type EntryDrop = {
	paneId: string;
	index?: number;
	/** The role the entry takes, ex. when it's dropped on a graph's right axis */
	role?: string;
};

/** A dragged entry, `from` is the binding it was dragged out of when it's from a widget */
export type DraggedEntry = { name: string; from?: { paneId: string; bindingId: string } };

/**
 * Bind a dropped entry to a pane's widget, at `to.index` or after its other bindings, even if the widget already shows it.
 * A binding dropped in its own pane is reordered, and one from another pane is moved out of it with its role.
 */
export function dropEntry(layout: PaneNode, dragged: DraggedEntry, to: EntryDrop): PaneNode {
	const { from } = dragged;
	const binding =
		(from && widgetBindings(findPane(layout, from.paneId)?.widget).find((other) => other.id === from.bindingId)) ??
		createBinding(dragged.name);
	const placed = to.role === undefined ? binding : { ...binding, role: to.role };
	const dropped = updateBindings(layout, to.paneId, (bindings) => {
		const others = bindings.filter((other) => other.id !== binding.id);
		return others.toSpliced(to.index ?? others.length, 0, placed);
	});
	return dropped === layout || from === undefined || from.paneId === to.paneId
		? dropped
		: removeBinding(dropped, from.paneId, binding.id);
}

/**
 * Show another widget type in a pane, keeping the bindings it accepts with their roles. Entries missing from the source
 * might be accepted once they're loaded, so only known mismatches are unbound. Uses the type's default entries if none are kept.
 */
export function changeWidgetType<E extends EntryInfo>(
	layout: PaneNode,
	paneId: string,
	type: WidgetDefinition<E>,
	entryOf: (name: string) => E | undefined,
): PaneNode {
	return changeWidgetKeeping(layout, paneId, type, (name) => {
		const entry = entryOf(name);
		return entry === undefined ? type.accepts.length > 0 : acceptsEntry(type, entry);
	});
}

/** `changeWidgetType()` for callers that already know which entries the new type accepts, ex. the native apps */
export function changeWidgetKeeping<E extends EntryInfo>(
	layout: PaneNode,
	paneId: string,
	type: WidgetDefinition<E>,
	accepts: (name: string) => boolean,
): PaneNode {
	const compatible = widgetBindings(findPane(layout, paneId)?.widget).filter(({ name }) => accepts(name));
	const bindings = type.id === 'value' ? compatible.slice(0, 1) : compatible;
	return setPaneWidget(
		layout,
		paneId,
		bindings.length > 0
			? withInitialOptions(type, { type: type.id, config: { bindings } }, layout)
			: createWidget(type, undefined, initialOptions(type, layout)),
	);
}

/**
 * Bindings as the widget shows them, with their entries, roles, and connections. A binding without a picked role (or
 * with one that doesn't fit) takes the role the widget infers from the bindings before it, or the first role no other
 * binding of its entry has, so a second binding of a robot's pose isn't drawn on top of it. Hidden bindings count too,
 * so hiding one doesn't change the others' roles. Connections that don't fit the bindings' roles are kept but not used.
 */
/** A visible source to find bound entries in, see `resolveBindings()` */
export type BindingSource<E extends EntryInfo = EntryInfo> = SourceTag & {
	/** What a binding pinned to it is saved with, see `Binding.pin` */
	readonly name: string;
	readonly entryNamed: (name: string) => E | undefined;
};

/**
 * Bindings with their entries, roles, and connections. Entries are found with `entryOf`, or in each of `sources`, the
 * visible sources with the time base first, when they're given. `parts` are the parts of the widget's robot, see
 * `widgetParts()`.
 */
export function resolveBindings<E extends EntryInfo>(
	type: WidgetDefinition<E>,
	bindings: readonly Binding[],
	entryOf: (name: string) => E | undefined,
	sources?: readonly BindingSource<E>[],
	parts: readonly PartEntry[] = [],
	lastEntryType?: (binding: Binding) => EntryInfo | undefined,
): WidgetBinding<E>[] {
	const resolved = bindings.map((binding) => {
		const candidates: readonly (BindingSource<E> | { entryNamed: typeof entryOf; tag?: undefined })[] =
			sources === undefined
				? [{ entryNamed: entryOf }]
				: sources.filter((source) => binding.pin === undefined || source.name === binding.pin);
		const found = candidates.flatMap((candidate) => {
			const entry = candidate.entryNamed(binding.name);
			return entry && acceptsEntry(type, entry, parts)
				? [{ entry, source: 'id' in candidate ? sourceTag(candidate) : undefined }]
				: [];
		});
		const entry = found[0]?.entry;
		// A remembered type can offer editing choices, but never supplies data or overrides an incompatible entry.
		const info = sources?.length === 0 ? lastEntryType?.(binding) : entry;
		const roles = info && type.roles && (entry || acceptsEntry(type, info, parts)) ? type.roles(info, parts) : [];
		const others = found.slice(1).flatMap(({ entry: other, source }) => (source ? [{ entry: other, source }] : []));
		return {
			binding,
			entry,
			info,
			source: found[0]?.source,
			others,
			roles,
			picked: roles.find((role) => role.id === binding.role),
		};
	});

	const counts = new Map<string, number>();
	/** Roles each entry's bindings have, picked ones first */
	const taken = new Map<string, Set<string>>();
	const single = new Map<string, string>();
	for (const { binding, picked } of resolved) {
		counts.set(binding.name, (counts.get(binding.name) ?? 0) + 1);
		const roles = taken.get(binding.name) ?? new Set();
		taken.set(binding.name, roles);
		if (picked) {
			roles.add(picked.id);
			if (picked.single && !single.has(picked.id)) {
				single.set(picked.id, binding.id);
			}
		}
	}

	// Connections are added once every binding has its role, since what can be connected depends on it
	const withRoles: Mutable<WidgetBinding<E>>[] = [];
	for (const { binding, entry, info, source, others: otherSources, roles, picked } of resolved) {
		const available =
			single.size === 0 ? roles : roles.filter(({ id }) => !single.has(id) || single.get(id) === binding.id);
		let role: RoleOption | undefined =
			picked && available.includes(picked)
				? picked
				: info && available.length > 0
					? type.inferRole?.(available, withRoles, info)
					: undefined;
		const others = taken.get(binding.name)!;
		if (role === undefined && available.length > 0) {
			role = available.find((option) => !option.manualOnly && !others.has(option.id)) ?? available[0]!;
		}
		if (type.id === 'field' && binding.ghost && role?.id === 'robot') {
			role = available.find((option) => option.id === 'ghost') ?? role;
		}
		if (role !== undefined) {
			others.add(role.id);
			if (role.single) {
				single.set(role.id, binding.id);
			}
		}
		const ghost =
			type.id === 'field' && canGhost(role?.id) ? role?.id === 'ghost' || binding.ghost === true : undefined;
		const withRole = {
			id: binding.id,
			name: binding.name,
			entry,
			source,
			others: otherSources,
			pin: binding.pin,
			roles,
			role,
			roleLabel:
				role && (roles.length > 1 || counts.get(binding.name)! > 1 || ghost === true)
					? ghostLabel(role, ghost)
					: undefined,
			hidden: binding.hidden === true,
			color: binding.color,
			ghost,
			robot: binding.robot,
			...(binding.camera !== undefined && { camera: binding.camera }),
			connects: undefined,
			sources: [],
		};
		withRoles.push({ ...withRole, connects: entry ? type.connects?.(withRole) : undefined });
	}

	const byId = new Map(withRoles.map((binding) => [binding.id, binding]));
	for (const [index, binding] of withRoles.entries()) {
		binding.sources =
			binding.connects === undefined
				? []
				: (bindings[index]!.sources ?? []).flatMap((id) => {
						const source = byId.get(id);
						return source && canConnect(source, binding) ? [source] : [];
					});
	}
	return withRoles;
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

function sourceTag({ id, label, index, labeled }: SourceTag): SourceTag {
	return { id, label, index, labeled };
}

// The layout edits the native apps make outside the renderer's own controls. They return a new layout, so a failed edit changes nothing.
import {
	canSplitPane,
	createPane,
	findPane,
	panes,
	setPaneWidget,
	splitPane,
	type Pane,
	type PaneNode,
} from '@doglog/dashboards/panes/layout';
import {
	addEntries,
	boundEntryCount,
	createWidget,
	entryLimit,
	setBoundEntries,
	unboundEntryNames,
	widgetBindings,
} from '@doglog/dashboards/widgets/bindings';
import { getWidgetDefinition } from '@doglog/dashboards/widgets/definitions';
import { initialOptions } from '@doglog/dashboards/widgets/options';
import type { SplitResize } from '@/panes/layout-dividers';
import { hashKey } from '@tanstack/react-query';
import * as z from 'zod';

/** The entries under a group in the native entry browser */
type EntryGroup = { name: string; widget: string; compatible: string[] }[];

/** A widget edited in the viewer, as JSON */
type WidgetChange = { pane: string; previous: string; value: string };

/** What a native app asks `changeDashboard` to do */
export type DashboardAction = {
	id: string;
	action: string;
	pane: string;
	value: string;
	entries: string[];
	parent?: string;
	after?: string;
	direction: 'row' | 'column';
	/** For `split`, whether the new pane goes before the pane */
	before?: boolean;
	/** For `unshare` on a folder, the dashboard that's shown, whose copy is returned if it's in the folder */
	target: string;
	compatible?: string[];
	/** The entries under a group, for `toggleGroup` */
	group?: EntryGroup;
	/** Widgets edited together in the viewer, ex. both sides of a moved binding, for `options` */
	changes?: WidgetChange[];
	/** For `resize` */
	resizes?: SplitResize[];
	checked?: boolean;
	previous: string;
	unit?: string;
	color?: number;
	scope?: string;
};

type Edit = { layout: PaneNode; focused: string };

function parseWidget(value: string) {
	return z.object({ type: z.string(), config: z.unknown() }).parse(JSON.parse(value));
}

// The document can return object keys in a different order after a round trip.
export const widgetDiffers = (widget: unknown, previous: string) =>
	hashKey([widget]) !== hashKey([parseWidget(previous)]);

export function makeWidget(type: string, entries: string[], layout: PaneNode) {
	const definition = getWidgetDefinition(type);
	if (!definition) {
		throw new Error('Unknown widget.');
	}
	return createWidget(definition, entries.length === 0 ? undefined : entries, initialOptions(definition, layout));
}

/** Save widgets edited together, ex. both sides of a moved binding. Moving one can't remove it from a widget without adding it to the other. */
export function applyWidgetChanges(layout: PaneNode, changes: WidgetChange[]): PaneNode {
	let next = layout;
	for (const { pane, previous, value } of changes) {
		const target = findPane(next, pane);
		if (!target) {
			throw new Error('This pane was closed.');
		}
		if (widgetDiffers(target.widget, previous)) {
			throw new Error('This widget changed. Reopen it before editing.');
		}
		const widget = parseWidget(value);
		if (widget.type !== target.widget?.type) {
			throw new Error('Widget type changed.');
		}
		next = setPaneWidget(next, pane, widget);
	}
	return next;
}

/** Split a pane, showing a widget in the new one */
export function splitWithWidget(
	layout: PaneNode,
	pane: string,
	{ direction, before = false }: Pick<DashboardAction, 'direction' | 'before'>,
	widget: Pane['widget'],
	full = 'No more panes fit in this direction.',
): Edit {
	if (!canSplitPane(layout, pane, direction)) {
		throw new Error(full);
	}
	const added = createPane();
	const next = splitPane(layout, pane, direction, added, before);
	return { layout: widget ? setPaneWidget(next, added.id, widget) : next, focused: added.id };
}

function entrySplit(layout: PaneNode, id: string): Pick<DashboardAction, 'direction'> {
	return { direction: canSplitPane(layout, id, 'row') ? 'row' : 'column' };
}

const noPaneForEntry = 'No more panes fit here. Choose another pane or create a new dashboard.';

/** Bind an entry to a pane, or to a new `type` widget beside it if the pane can't show it. Without a type, every binding of the entry is removed. */
export function toggleEntry(
	layout: PaneNode,
	{ id, widget }: Pane,
	name: string,
	type: string | undefined,
	compatible: string[] = [],
): Edit {
	const bindings = widgetBindings(widget);
	if (type === undefined) {
		const kept = bindings.map((binding) => binding.name).filter((bound) => bound !== name);
		return { layout: setBoundEntries(layout, id, kept), focused: id };
	}
	if (!widget) {
		return { layout: setPaneWidget(layout, id, makeWidget(type, [name], layout)), focused: id };
	}
	if (
		(widget.type === type || compatible.includes(widget.type)) &&
		boundEntryCount(bindings) < entryLimit(widget.type)
	) {
		return { layout: addEntries(layout, id, [name]), focused: id };
	}
	return splitWithWidget(layout, id, entrySplit(layout, id), makeWidget(type, [name], layout), noPaneForEntry);
}

const acceptedEntries = (group: EntryGroup, type: string) =>
	group.filter(({ compatible }) => compatible.includes(type)).map(({ name }) => name);

/** A widget for a group, of the type most of its entries use by default, or the first entry's on ties */
function groupWidget(group: EntryGroup, layout: PaneNode) {
	const counts = new Map<string, number>();
	for (const { widget } of group) {
		counts.set(widget, (counts.get(widget) ?? 0) + 1);
	}
	let type: string | undefined;
	let most = 0;
	for (const [widget, count] of counts) {
		if (count > most) {
			most = count;
			type = widget;
		}
	}
	if (type === undefined) {
		throw new Error('Cannot create a widget for an empty group');
	}
	return makeWidget(type, acceptedEntries(group, type), layout);
}

/** Add the entries of a group that a pane's widget accepts, or a widget for the group if none fit. Unchecking removes all of them. */
export function toggleGroup(layout: PaneNode, { id, widget }: Pane, group: EntryGroup, checked: boolean): Edit {
	const bindings = widgetBindings(widget);
	if (!checked) {
		const removed = new Set(group.map(({ name }) => name));
		const kept = bindings.map(({ name }) => name).filter((name) => !removed.has(name));
		return { layout: setBoundEntries(layout, id, kept), focused: id };
	}
	if (!widget) {
		return { layout: setPaneWidget(layout, id, groupWidget(group, layout)), focused: id };
	}
	const accepted = acceptedEntries(group, widget.type);
	const count = boundEntryCount(bindings) + unboundEntryNames(bindings, accepted).length;
	if (accepted.length > 0 && count <= entryLimit(widget.type)) {
		return { layout: addEntries(layout, id, accepted), focused: id };
	}
	return splitWithWidget(layout, id, entrySplit(layout, id), groupWidget(group, layout), noPaneForEntry);
}

/** Tune a folder in a tuning pane the dashboard already has, preferring the active one, or a new one */
export function tuneFolder(layout: PaneNode, active: Pane, folder: string): Edit {
	const names = [`${folder}/*`];
	const tuning = [active, ...panes(layout)].find(({ widget }) => widget?.type === 'tuning');
	if (tuning) {
		return { layout: addEntries(layout, tuning.id, names), focused: tuning.id };
	}
	const added = makeWidget('tuning', names, layout);
	if (!active.widget) {
		return { layout: setPaneWidget(layout, active.id, added), focused: active.id };
	}
	return splitWithWidget(layout, active.id, entrySplit(layout, active.id), added);
}

// Turns agents' layout and widget input into dashboard layouts, checking it the way the user's edits are limited
import { AgentError } from './agent-error.ts';
import { type LayoutInput, type WidgetInput, optionsSchema } from './schemas.ts';
import type { PartEntry } from '../three/robot-parts.ts';
import type { EntryInfo } from '../data/entry-kind.ts';
import { createId } from '../lib/random-id.ts';
import {
	type Binding,
	fieldEntryParts,
	connectBindings,
	createWidget,
	resolveBindings,
	setBindingGhost,
	setBindingPick,
	setBindingRole,
	toggleBindingHidden,
	widgetBindings,
} from '../widgets/bindings.ts';
import { widgetParts } from '../widgets/config-bindings.ts';
import { canGhost } from '../widgets/field/roles.ts';
import { initialOptions } from '../widgets/options.ts';
import { widgetInfos } from '../widgets/widget-info.ts';
import { acceptsEntry, bindsEntries, canConnect, type WidgetDefinition } from '../widgets/widget-definition.ts';
import {
	createPane,
	findPane,
	maxPanesAlong,
	panesAlong,
	type PaneNode,
	setPaneWidget,
	type SplitDirection,
} from '../panes/layout.ts';
import { normalize } from '../panes/split-sizes.ts';

export type EntryOf<E extends EntryInfo> = (name: string) => E | undefined;

type AgentWidget<E extends EntryInfo> = WidgetDefinition<E> & { readonly roleIds?: readonly string[] };

/**
 * The widget types and entries agents' layouts are checked against. Studio passes its widget types and the active
 * source's entries, Cloud passes the widget definitions and no entries, see `cloud/worker/agent`.
 */
export type LayoutContext<E extends EntryInfo> = {
	readonly widgetType: (id: string) => AgentWidget<E> | undefined;
	readonly entryOf: EntryOf<E>;
};

const directionNames: Record<SplitDirection, string> = { row: 'side by side', column: 'stacked' };

export function tooManyPanes(direction: SplitDirection): AgentError {
	return new AgentError(`At most ${maxPanesAlong} panes fit ${directionNames[direction]}.`);
}

/** Rejects layouts with more panes in a row or column than fit, like the user can't split panes further */
function checkPanesFit(layout: PaneNode): void {
	for (const direction of ['row', 'column'] as const) {
		if (panesAlong(layout, direction) > maxPanesAlong) {
			throw tooManyPanes(direction);
		}
	}
}

/**
 * Checks that a widget can show an entry in a role, as the user could bind it. Entries missing from the source can be
 * bound with any of the widget's roles, in case they're loaded later.
 */
export function checkBinding<E extends EntryInfo>(
	type: AgentWidget<E>,
	name: string,
	role: string | undefined,
	entryOf: EntryOf<E>,
	parts?: readonly PartEntry[],
): void {
	if (!bindsEntries(type)) {
		throw new AgentError(
			type.optionFromEntry
				? `${type.name} widgets don't show entries, pick what they show with their options instead.`
				: `${type.name} widgets don't show entries.`,
		);
	}
	const entry = entryOf(name);
	if (entry && !acceptsEntry(type, entry, parts)) {
		throw new AgentError(
			`${type.name} widgets can't show \`${name}\` (${entry.type}). See \`dashboard_create\` for what they accept.`,
		);
	}
	if (role === undefined) {
		return;
	}
	const roles: readonly string[] =
		type.roleIds ?? widgetInfos.find((info) => info.id === type.id)?.roles.map((option) => option.id) ?? [];
	if (!roles.includes(role)) {
		throw new AgentError(
			roles.length === 0
				? `${type.name} widgets don't have roles.`
				: `\`${role}\` isn't a role of ${type.name} widgets, which has \`${roles.join('`, `')}\`.`,
		);
	}
	const fits = entry && type.roles ? type.roles(entry, []).map((option) => option.id) : roles;
	if (!fits.includes(role)) {
		throw new AgentError(`\`${name}\` (${entry?.type}) can't be \`${role}\`, it can be \`${fits.join('`, `')}\`.`);
	}
}

/** Checks that every connection between bindings is one the user could make, when both bindings' entries are known */
export function checkConnections<E extends EntryInfo>(
	type: WidgetDefinition<E>,
	bindings: readonly Binding[],
	entryOf: EntryOf<E>,
): void {
	const resolved = resolveBindings(type, bindings, entryOf);
	const byId = new Map(resolved.map((binding) => [binding.id, binding]));
	for (const [index, target] of resolved.entries()) {
		for (const sourceId of bindings[index]!.sources ?? []) {
			const source = byId.get(sourceId);
			if (!source || source.id === target.id) {
				throw new AgentError('A binding can only be connected to another binding in the same widget.');
			}
			if (source.entry && target.entry && (!canConnect(source, target) || source.sources.includes(target))) {
				throw new AgentError(
					`\`${target.name}\` can't be connected from \`${source.name}\`. Lines are drawn from a single robot, ghost, or point to another robot, ghost, point, points, or path, one way, and parts and mechanisms are attached to a robot or ghost.`,
				);
			}
		}
	}
}

export function applyBindingInput(
	layout: PaneNode,
	paneId: string,
	binding: Binding,
	{
		role,
		color,
		hidden,
		robot,
	}: {
		role?: string | undefined;
		color?: number | null | undefined;
		hidden?: boolean | undefined;
		robot?: string | null | undefined;
	},
): PaneNode {
	let next = layout;
	if (role !== undefined) {
		next = setBindingRole(next, paneId, binding.id, role);
	}
	if (color !== undefined) {
		next = setBindingPick(next, paneId, binding.id, 'color', color ?? undefined);
	}
	if (robot !== undefined) {
		next = setBindingPick(next, paneId, binding.id, 'robot', robot ?? undefined);
	}
	if (hidden !== undefined && hidden !== (binding.hidden === true)) {
		next = toggleBindingHidden(next, paneId, binding.id);
	}
	return next;
}

/** Draws a binding as a ghost or not, once its role is set and the bindings its role is inferred from are bound */
export function applyGhostInput<E extends EntryInfo>(
	layout: PaneNode,
	paneId: string,
	bindingId: string,
	ghost: boolean | undefined,
	type: WidgetDefinition<E>,
	entryOf: EntryOf<E>,
): PaneNode {
	if (ghost === undefined) {
		return layout;
	}
	if (type.id !== 'field') {
		throw new AgentError(`${type.name} widgets don't draw ghosts.`);
	}
	const widget = findPane(layout, paneId)?.widget;
	const bindings = widgetBindings(widget);
	const role =
		resolveBindings(type, bindings, entryOf, undefined, widgetParts(widget, bindings)).find(
			({ id }) => id === bindingId,
		)?.role?.id ?? bindings.find(({ id }) => id === bindingId)?.role;
	if (ghost && role !== undefined && !canGhost(role)) {
		throw new AgentError(`\`${role}\` can't be a ghost, make the robot it's connected from one instead.`);
	}
	if (!ghost && role === undefined) {
		// It could be inferred as a ghost once its entry is loaded
		throw new AgentError("The entry isn't in the active source, so set its `role` too, ex. `robot`.");
	}
	return setBindingGhost(layout, paneId, bindingId, role, ghost);
}

/** The value saved for an option an agent set, see `WidgetOption.fromAgent` */
export function agentOptionValue<E extends EntryInfo>(
	type: WidgetDefinition<E>,
	paneId: string,
	id: string,
	value: string,
): string {
	const fromAgent = type.options?.find((option) => option.id === id)?.fromAgent;
	try {
		return fromAgent ? fromAgent(value, paneId) : value;
	} catch (error) {
		throw new AgentError(error instanceof Error ? error.message : String(error));
	}
}

/** Option picks from agent input, `null` goes back to inferring the option or its default */
function optionPicks<E extends EntryInfo>(
	type: WidgetDefinition<E>,
	layout: PaneNode,
	paneId: string,
	options: Readonly<Record<string, string | null | undefined>> | undefined,
): Record<string, string> {
	const picks: Record<string, string> = initialOptions(type, layout);
	for (const [id, value] of Object.entries(options ?? {})) {
		if (value === null) {
			delete picks[id];
		} else if (value !== undefined) {
			picks[id] = agentOptionValue(type, paneId, id, value);
		}
	}
	return picks;
}

export function inputWidgetType<E extends EntryInfo>(
	input: WidgetInput,
	widgetType: LayoutContext<E>['widgetType'],
): WidgetDefinition<E> {
	const type = widgetType(input.type);
	if (!type) {
		throw new AgentError(`Widget \`${input.type}\` isn't available. Check that its extension is active.`);
	}
	if (input.type.includes('/') && input.options) {
		const result = optionsSchema(type.options ?? []).safeParse(input.options);
		if (!result.success) {
			throw new AgentError(`Invalid options for ${type.name}. ${result.error.message}`);
		}
	}
	return type;
}

export function showInputWidget<E extends EntryInfo>(
	layout: PaneNode,
	paneId: string,
	input: WidgetInput,
	{ widgetType, entryOf }: LayoutContext<E>,
): PaneNode {
	const type = inputWidgetType(input, widgetType);
	const { bindings } = input;

	const widget = createWidget(
		type,
		bindings?.map((binding) => binding.entry),
		optionPicks(type, layout, paneId, input.options),
	);
	let next = setPaneWidget(layout, paneId, widget);
	const created = widgetBindings(widget);
	for (const [index, binding] of (bindings ?? []).entries()) {
		const target = created[index]!;
		next = applyBindingInput(next, paneId, target, binding);
		for (const sourceIndex of binding.connectedFrom ?? []) {
			const source = created[sourceIndex];
			if (!source || sourceIndex === index) {
				throw new AgentError(
					`Binding ${index} can't be connected from binding ${sourceIndex}, there's no other binding there.`,
				);
			}
			next = connectBindings(next, paneId, source.id, target.id);
		}
	}
	for (const [index, { ghost }] of (bindings ?? []).entries()) {
		next = applyGhostInput(next, paneId, created[index]!.id, ghost, type, entryOf);
	}
	const shown = findPane(next, paneId)?.widget;
	const parts = fieldEntryParts(type, shown, entryOf);
	for (const binding of bindings ?? []) {
		checkBinding(type, binding.entry, binding.role, entryOf, parts);
	}
	checkConnections(type, widgetBindings(shown), entryOf);
	return next;
}

/** A layout from agent input, with new IDs. Throws an `AgentError` if the user couldn't make it. */
export function createInputLayout<E extends EntryInfo>(input: LayoutInput, context: LayoutContext<E>): PaneNode {
	const widgets: { paneId: string; widget: WidgetInput }[] = [];
	const build = (node: LayoutInput): PaneNode => {
		if (node.kind === 'pane') {
			const pane = { ...createPane(), size: node.size };
			if (node.widget) {
				widgets.push({ paneId: pane.id, widget: node.widget });
			}
			return pane;
		}
		return {
			kind: 'split',
			id: createId(),
			direction: node.direction,
			size: node.size,
			children: node.children.map((child) => build(child)),
		};
	};

	let layout = normalize({ ...build(input), size: undefined });
	checkPanesFit(layout);
	// One at a time, so widgets start like they would added one after another, ex. controllers show different ports
	for (const { paneId, widget } of widgets) {
		layout = showInputWidget(layout, paneId, widget, context);
	}
	return layout;
}

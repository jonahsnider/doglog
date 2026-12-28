// The pane and binding edits agents make, as changes to a layout, so Studio's windows and Cloud's hosted MCP server
// check and make them the same way, see `studio/src/agent/pane-handlers.ts` and `cloud/worker/agent`
import { AgentError } from './agent-error.ts';
import type { Handlers } from './commands.ts';
import {
	agentOptionValue,
	inputWidgetType,
	applyBindingInput,
	applyGhostInput,
	checkBinding,
	checkConnections,
	type LayoutContext,
	showInputWidget,
	tooManyPanes,
} from './layouts.ts';
import type { EntryInfo } from '../data/entry-kind.ts';
import {
	canMovePane,
	canSplitPane,
	createPane,
	findPane,
	findParent,
	type Pane,
	type PaneNode,
	panes,
	resizeSplit,
	setPaneWidget,
	type SplitDirection,
	splitPane,
} from '../panes/layout.ts';
import { childSizes } from '../panes/split-sizes.ts';
import {
	changeWidgetType,
	connectBindings,
	createWidget,
	disconnectBindings,
	dropEntry,
	fieldEntryParts,
	removeBinding,
	widgetBindings,
} from '../widgets/bindings.ts';
import { initialOptions, setWidgetOption } from '../widgets/options.ts';
import type { WidgetDefinition } from '../widgets/widget-definition.ts';

type Input<Name extends keyof Handlers> = Parameters<Handlers[Name]>[0];

export function requirePane(layout: PaneNode, paneId: string): Pane {
	const pane = findPane(layout, paneId);
	if (!pane) {
		throw new AgentError(`The dashboard has no pane \`${paneId}\`, see \`dashboard_get\`.`);
	}
	return pane;
}

function requireWidgetType<E extends EntryInfo>(pane: Pane, context: LayoutContext<E>): WidgetDefinition<E> {
	const type = pane.widget && context.widgetType(pane.widget.type);
	if (!type) {
		throw new AgentError('The pane has no widget, show one with `pane_update` first.');
	}
	return type;
}

function requireBinding(layout: PaneNode, bindingId: string) {
	for (const pane of panes(layout)) {
		const binding = widgetBindings(pane.widget).find((other) => other.id === bindingId);
		if (binding) {
			return { pane, binding };
		}
	}
	throw new AgentError(`The dashboard has no binding \`${bindingId}\`, see \`dashboard_get\`.`);
}

/** `preferred` first, as Studio splits a pane when the user adds a widget to it, see `addDashboardWidget()` */
function addDirection(layout: PaneNode, paneId: string, preferred: SplitDirection): SplitDirection {
	const other: SplitDirection = preferred === 'row' ? 'column' : 'row';
	const direction = [preferred, other].find((option) => canSplitPane(layout, paneId, option));
	if (direction === undefined) {
		throw tooManyPanes(preferred);
	}
	return direction;
}

/** Give a pane `size` of its split, the others keep their shares of the rest */
function resizePane(layout: PaneNode, paneId: string, size: number): PaneNode {
	const parent = findParent(layout, paneId);
	if (!parent) {
		throw new AgentError("The only pane fills the dashboard, so it can't be resized.");
	}
	const sizes = childSizes(parent);
	const index = parent.children.findIndex((child) => child.id === paneId);
	const rest = 1 - sizes[index]!;
	return resizeSplit(
		layout,
		parent.id,
		sizes.map((other, otherIndex) => (otherIndex === index ? size : (other / rest) * (1 - size))),
	);
}

/** `pane_create`, splitting along `preferred` when the agent didn't pick a direction */
export function createPaneEdit<E extends EntryInfo>(
	layout: PaneNode,
	{ paneId, direction, widget }: Input<'pane_create'>,
	context: LayoutContext<E>,
	preferred: SplitDirection,
): { layout: PaneNode; paneId: string } {
	requirePane(layout, paneId);
	const split = direction ?? addDirection(layout, paneId, preferred);
	if (!canSplitPane(layout, paneId, split)) {
		throw tooManyPanes(split);
	}
	const newPane = createPane();
	const added = splitPane(layout, paneId, split, newPane);
	return { layout: widget ? showInputWidget(added, newPane.id, widget, context) : added, paneId: newPane.id };
}

export function updatePaneEdit<E extends EntryInfo>(
	layout: PaneNode,
	{ paneId, widget, size }: Input<'pane_update'>,
	context: LayoutContext<E>,
) {
	const pane = requirePane(layout, paneId);
	let next = layout;
	if (widget === null) {
		next = setPaneWidget(next, paneId, undefined);
	} else if (widget !== undefined) {
		const type = inputWidgetType(widget, context.widgetType);
		if (pane.widget === undefined) {
			next = setPaneWidget(next, paneId, createWidget(type, undefined, initialOptions(type, next)));
		} else if (pane.widget.type !== type.id) {
			next = changeWidgetType(next, paneId, type, context.entryOf);
		}
		for (const [id, value] of Object.entries(widget.options ?? {})) {
			next = setWidgetOption(
				next,
				paneId,
				id,
				value === null || value === undefined ? undefined : agentOptionValue(type, paneId, id, value),
			);
		}
	}
	return size === undefined ? next : resizePane(next, paneId, size);
}

/** Throws when `pane_move` can't move the pane, as the user couldn't */
export function checkPaneMove(layout: PaneNode, { paneId, targetPaneId, side }: Input<'pane_move'>): void {
	requirePane(layout, paneId);
	requirePane(layout, targetPaneId);
	if (paneId === targetPaneId) {
		throw new AgentError("A pane can't be moved beside itself.");
	}
	if (!canMovePane(layout, paneId, targetPaneId, side)) {
		throw tooManyPanes(side === 'left' || side === 'right' ? 'row' : 'column');
	}
}

export function createBindingsEdit<E extends EntryInfo>(
	layout: PaneNode,
	{ paneId, bindings }: Input<'binding_create'>,
	context: LayoutContext<E>,
): { layout: PaneNode; bindingIds: string[] } {
	const type = requireWidgetType(requirePane(layout, paneId), context);
	let next = layout;
	const bindingIds: string[] = [];
	for (const input of bindings) {
		// Like the user dropping the entry on the widget, which adds it last
		next = dropEntry(next, { name: input.entry }, { paneId });
		const binding = widgetBindings(findPane(next, paneId)?.widget).at(-1)!;
		next = applyBindingInput(next, paneId, binding, input);
		next = applyGhostInput(next, paneId, binding.id, input.ghost, type, context.entryOf);
		bindingIds.push(binding.id);
	}
	const parts = fieldEntryParts(type, findPane(next, paneId)?.widget, context.entryOf);
	for (const { entry, role } of bindings) {
		checkBinding(type, entry, role, context.entryOf, parts);
	}
	return { layout: next, bindingIds };
}

export function updateBindingEdit<E extends EntryInfo>(
	layout: PaneNode,
	{ bindingId, role, color, hidden, ghost, robot, connectedFrom }: Input<'binding_update'>,
	context: LayoutContext<E>,
): PaneNode {
	const { pane, binding } = requireBinding(layout, bindingId);
	const type = requireWidgetType(pane, context);
	checkBinding(type, binding.name, role, context.entryOf, fieldEntryParts(type, pane.widget, context.entryOf));
	if (robot !== undefined && type.id !== 'field') {
		throw new AgentError(`${type.name} widgets don't pick a robot for each binding.`);
	}
	let next = applyBindingInput(layout, pane.id, binding, { role, color, hidden, robot });
	next = applyGhostInput(next, pane.id, bindingId, ghost, type, context.entryOf);
	if (connectedFrom !== undefined) {
		if (!type.connects) {
			throw new AgentError(`${type.name} widgets don't connect bindings.`);
		}
		const current = new Set(binding.sources);
		const wanted = new Set(connectedFrom);
		for (const sourceId of [...current].filter((id) => !wanted.has(id))) {
			next = disconnectBindings(next, pane.id, sourceId, bindingId);
		}
		for (const sourceId of [...wanted].filter((id) => !current.has(id))) {
			next = connectBindings(next, pane.id, sourceId, bindingId);
		}
		// Bindings can't be connected to themselves, or both ways
		const connected = new Set(requireBinding(next, bindingId).binding.sources);
		const skipped = [...wanted].filter((id) => !connected.has(id));
		if (skipped.length > 0) {
			throw new AgentError(`\`${skipped.join('`, `')}\` can't be connected, since this binding is connected from it.`);
		}
		checkConnections(type, widgetBindings(findPane(next, pane.id)?.widget), context.entryOf);
	}
	return next;
}

export function deleteBindingEdit(layout: PaneNode, { bindingId }: Input<'binding_delete'>): PaneNode {
	return removeBinding(layout, requireBinding(layout, bindingId).pane.id, bindingId);
}

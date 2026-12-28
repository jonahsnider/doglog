// Dashboards as agents read them, with what won't show the way it was probably meant, see `dashboard_get`
import type { EntryOf, LayoutContext } from './layouts.ts';
import type { EntryInfo } from '../data/entry-kind.ts';
import type { PaneNode, SplitDirection, Widget } from '../panes/layout.ts';
import { childSizes } from '../panes/split-sizes.ts';
import { resolveBindings, widgetBindings } from '../widgets/bindings.ts';
import { widgetParts, withoutStrayParts } from '../widgets/config-bindings.ts';
import { optionValues } from '../widgets/options.ts';
import { bindsEntries, type WidgetDefinition } from '../widgets/widget-definition.ts';

/** How a binding shows in `dashboard_get` */
function describeBindings<E extends EntryInfo>(
	type: WidgetDefinition<E>,
	widget: Widget,
	entryOf: EntryOf<E>,
	sourceOpen: boolean,
) {
	const bindings = widgetBindings(widget);
	const resolved = resolveBindings(type, bindings, entryOf, undefined, widgetParts(widget, bindings));
	const shown = new Set(withoutStrayParts(resolved).map(({ id }) => id));
	const described = resolved.map((binding, index) => {
		const { role, ghost, sources } = bindings[index]!;
		const entry = entryOf(binding.name);
		const problems: string[] = [];
		if (sourceOpen && entry === undefined) {
			problems.push("The entry isn't in the active source.");
		} else if (entry && binding.entry === undefined) {
			problems.push(`${type.name} widgets can't show ${entry.type} entries.`);
		} else if (binding.entry && role !== undefined && binding.role?.id !== role) {
			problems.push(`\`${role}\` doesn't fit ${binding.entry.type} entries, so it's shown as \`${binding.role?.id}\`.`);
		}
		const unused = (sources ?? []).filter((id) => !binding.sources.some((source) => source.id === id));
		if (binding.entry && unused.length > 0) {
			problems.push(`Lines from ${unused.join(', ')} aren't drawn, they aren't a single robot, ghost, or point.`);
		}
		return {
			id: binding.id,
			entry: binding.name,
			// The picked role is kept without an entry to infer one from
			role: binding.role?.id ?? role,
			color: binding.color,
			hidden: binding.hidden ? true : undefined,
			ghost: (binding.ghost ?? ghost) === true ? true : undefined,
			robot: binding.robot,
			connectedFrom: sources,
			problems: problems.length > 0 ? problems : undefined,
		};
	});
	return described.filter(({ id }) => shown.has(id));
}

function describeWidget<E extends EntryInfo>(
	widget: Widget,
	{ widgetType, entryOf }: LayoutContext<E>,
	sourceOpen: boolean,
	mobile: boolean,
) {
	const type = widgetType(widget.type);
	if (!type) {
		return { type: widget.type, problems: ['Unknown widget type, it may be from a newer version of Studio.'] };
	}
	const bindings = describeBindings(type, widget, entryOf, sourceOpen);
	const options = optionValues(type, widget, resolveBindings(type, widgetBindings(widget), entryOf), mobile);
	return {
		type: type.id,
		options: Object.keys(options).length > 0 ? options : undefined,
		bindings: bindsEntries(type) ? bindings : undefined,
		problems: bindsEntries(type) && bindings.length === 0 ? ['No entries are bound.'] : undefined,
	};
}

type DescribedNode =
	| { kind: 'pane'; id: string; size?: number; widget: ReturnType<typeof describeWidget> | null }
	| { kind: 'split'; id: string; size?: number; direction: SplitDirection; children: DescribedNode[] };

/**
 * A layout as `dashboard_get` shows it, with each node's share of its parent split, rounded to keep it readable.
 * `mobile` picks the options a phone would infer.
 */
export function describeLayout<E extends EntryInfo>(
	node: PaneNode,
	context: LayoutContext<E>,
	sourceOpen: boolean,
	mobile: boolean,
	size?: number,
): DescribedNode {
	if (node.kind === 'pane') {
		const widget = node.widget ? describeWidget(node.widget, context, sourceOpen, mobile) : null;
		return { kind: 'pane', id: node.id, size, widget };
	}
	const sizes = childSizes(node);
	return {
		kind: 'split',
		id: node.id,
		size,
		direction: node.direction,
		children: node.children.map((child, index) =>
			describeLayout(child, context, sourceOpen, mobile, Math.round((sizes[index] ?? 0) * 1000) / 1000),
		),
	};
}

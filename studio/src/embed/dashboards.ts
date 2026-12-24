// The host page's dashboards, in the agent commands' layout form, see the embedding spec
import type { EmbedDashboard as ExportedDashboard, EmbedLayout, EmbedWidget } from '@team581/doglog-studio-embed';
import * as z from 'zod';
import { AgentError } from '@doglog/dashboards/agent/agent-error';
import { createInputLayout } from '@doglog/dashboards/agent/layouts';
import { type LayoutInput, layoutSchema } from '@doglog/dashboards/agent/schemas';
import { docs, getDashboards, getDoc, idsStore } from '@/dashboards/dashboards';
import { flushData, getEntry } from '@/data/data-store';
import { createPane, type PaneNode, type Widget } from '@doglog/dashboards/panes/layout';
import { widgetBindings } from '@doglog/dashboards/widgets/bindings';
import { isListedBinding } from '@doglog/dashboards/widgets/config-bindings';
import { getWidgetType } from '@/widgets/registry';

export const embedDashboardSchema = z.strictObject({
	id: z.string().min(1),
	name: z.string().optional(),
	locked: z.boolean().optional(),
	layout: layoutSchema.optional(),
});

type EmbedDashboard = z.output<typeof embedDashboardSchema>;

/** JSON with sorted keys and without `undefined`, so equal dashboards compare equal however they were built */
function canonical(value: unknown): string {
	return JSON.stringify(value, (_key, inner: unknown) =>
		inner !== null && typeof inner === 'object' && !Array.isArray(inner)
			? Object.fromEntries(Object.entries(inner).toSorted(([a], [b]) => (a < b ? -1 : 1)))
			: inner,
	);
}

/** Leaves out `undefined` properties, which messages keep and the host's layouts can't have */
function defined<T extends object>(object: T): T {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The same object without `undefined` properties
	return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined)) as T;
}

function exportWidget(widget: Widget): EmbedWidget {
	const saved = z
		.object({ options: z.record(z.string(), z.unknown()).catch({}) })
		.catch({ options: {} })
		.parse(widget.config).options;
	const options = Object.fromEntries(
		Object.entries(saved).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
	);
	// Bindings listed from a robot's config come back with the robot
	const bindings = widgetBindings(widget).filter(({ id }) => !isListedBinding(id));
	const indexes = new Map(bindings.map(({ id }, index) => [id, index]));
	return defined({
		type: widget.type,
		options: Object.keys(options).length > 0 ? options : undefined,
		bindings:
			bindings.length > 0
				? bindings.map(({ name, role, color, hidden, robot, sources }) => {
						const connectedFrom = (sources ?? []).flatMap((id) => {
							const index = indexes.get(id);
							return index === undefined ? [] : [index];
						});
						return defined({
							entry: name,
							role,
							color,
							hidden,
							robot,
							connectedFrom: connectedFrom.length > 0 ? connectedFrom : undefined,
						});
					})
				: undefined,
	});
}

function exportLayout(node: PaneNode): EmbedLayout {
	if (node.kind === 'pane') {
		return defined({ kind: 'pane', widget: node.widget && exportWidget(node.widget), size: node.size });
	}
	return defined({
		kind: 'split',
		direction: node.direction,
		size: node.size,
		children: node.children.map((child) => exportLayout(child)),
	});
}

/** Every dashboard, as the host gets them */
function exportDashboards(): ExportedDashboard[] {
	return getDashboards().map(({ id, name, locked, layout }) =>
		defined({ id, name, locked: locked === true || undefined, layout: exportLayout(layout) }),
	);
}

/** What the host last passed, and the dashboards it gave, so passing it again before they change does nothing */
let lastHostInput: { input: string; built: string } | undefined;
/** What Studio last told the host */
let lastExported: string | undefined;
/** Set while the host's dashboards replace Studio's, which isn't a change to tell it about */
let settingHost = false;

function hasUnsupportedWidget(layout: LayoutInput | undefined): boolean {
	if (layout === undefined) {
		return false;
	}
	return layout.kind === 'pane'
		? layout.widget?.type === 'notepad' || layout.widget?.type === 'tuning'
		: layout.children.some(hasUnsupportedWidget);
}

/** Replace the dashboards with the host's, unless they're the ones Studio has. Throws an `AgentError` for invalid ones. */
export function setHostDashboards(dashboards: readonly EmbedDashboard[]): void {
	const input = canonical(dashboards);
	const current = canonical(exportDashboards());
	if (input === current || (input === lastHostInput?.input && current === lastHostInput.built)) {
		return;
	}
	if (new Set(dashboards.map(({ id }) => id)).size !== dashboards.length) {
		throw new AgentError('Each dashboard needs its own ID.');
	}
	const unsupported = dashboards.find(({ layout }) => hasUnsupportedWidget(layout));
	if (unsupported) {
		throw new AgentError(`Remove Notepad and Tuning widgets from the \`${unsupported.id}\` dashboard.`);
	}
	flushData();
	// Every layout is checked before any dashboard changes
	const built = dashboards.map(({ id, name, locked, layout }) => ({
		id,
		name: name?.trim() === '' ? undefined : name?.trim(),
		locked: locked === true || undefined,
		layout: layout ? createInputLayout(layout, { widgetType: getWidgetType, entryOf: getEntry }) : createPane(),
	}));
	settingHost = true;
	try {
		for (const { id, ...contents } of built) {
			// A dashboard with the same ID starts over with the host's contents
			docs.delete(id);
			getDoc(id, contents);
		}
		idsStore.set(built.map(({ id }) => id));
	} finally {
		settingHost = false;
	}
	lastExported = canonical(exportDashboards());
	lastHostInput = { input, built: lastExported };
}

/** The dashboards to tell the host about, `undefined` when they're the ones it already has */
export function changedDashboards(): ExportedDashboard[] | undefined {
	if (settingHost) {
		return undefined;
	}
	const dashboards = exportDashboards();
	const exported = canonical(dashboards);
	if (exported === lastExported) {
		return undefined;
	}
	lastExported = exported;
	return dashboards;
}

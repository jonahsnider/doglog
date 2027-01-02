import { entrySource } from './entry-sources';
import type { ResourceRef } from '../../../packages/extension-sdk/src/resources';
import { availableCommands, commandMenu, commandMenuItem } from '@/extensions/commands';
import { embeddedLogName, intentCommands } from '@/commands/intent-commands';
import { type IntentRequest, type RegisteredCommand, runIntent, runInteractive } from '@/commands/registry';
import { sourceId, getSources } from '@/data/source-store';
import { sourceRef } from '@/extensions/source-refs';
import { getExtensionWidgets } from '@/extensions/registration';
import { addDashboardWidget } from '@/dashboards/add-widget';
import { deviceTarget } from '@/data/device-names';
import { isMobileLayout } from '@/lib/mobile-layout';
import { getRobotProjects } from '@/three/robot-projects';
import { canEditDashboards } from '@/embed/options';
import { embedded } from '@/embed/mode';
import type { useNavigate } from '@tanstack/react-router';
import { getFieldEntryParts } from '@/widgets/source-entries';
import type { MenuAction, MenuEntry } from '@/components/app-context-menu';
import { dropDashboardEntry } from '@/dashboards/entry-drop';
import { getDashboard } from '@/dashboards/dashboards';
import { deleteComputed, editComputed, newComputed } from '@/computed/editing';
import { getComputedEntries } from '@/dashboards/computed';
import { ComputedEntry } from '@/data/computed-entry';
import { type Entry, getVisibleEntry } from '@/data/data-store';
import { formatValueForCopy } from '@/data/format-value';
import { embeddedLogFormat } from '@/data/samples';
import { droppedEntryName, type EntryDragData } from '@/entries/drag';
import { panes } from '@doglog/dashboards/panes/layout';
import { getCursorTime } from '@/timeline/timeline';
import { createWidget, boundEntryCount, entryLimit, widgetBindings } from '@doglog/dashboards/widgets/bindings';
import { optionValues } from '@doglog/dashboards/widgets/options';
import { getWidgetType, liveTunable } from '@/widgets/registry';
import { acceptsDrop, widgetTitle } from '@doglog/dashboards/widgets/widget-definition';

/** Copies the value at the cursor, read when chosen since rows don't re-render as the cursor moves */
function copyValue(entry: Entry): void {
	const time = getCursorTime();
	const value = time === undefined ? undefined : entry.samples.valueAt(time);
	if (value !== undefined) {
		void navigator.clipboard.writeText(formatValueForCopy(value));
	}
}

/** Existing destinations for a single drop, numbered in layout order if they have the same title. */
export function widgetDestinationItems(dashboardId: string, dragged: EntryDragData): MenuAction[] {
	const dashboard = getDashboard(dashboardId);
	if (!dashboard) {
		return [];
	}
	const widgets = panes(dashboard.layout).flatMap(({ id, widget }) => {
		const type = widget && getWidgetType(widget.type);
		if (!type || type.optionFromEntry) {
			return [];
		}
		const parts = getFieldEntryParts(type, widget);
		const name = droppedEntryName(type, dragged, parts);
		return [
			{
				id,
				title: widgetTitle(type, optionValues(type, widget, [])),
				available:
					id !== dragged.paneId &&
					acceptsDrop(type, name, getVisibleEntry(name), parts) &&
					boundEntryCount(widgetBindings(widget)) < entryLimit(type.id),
			},
		];
	});
	return widgets.flatMap((widget) => {
		if (!widget.available) {
			return [];
		}
		const same = widgets.filter(({ title }) => title === widget.title);
		return [
			{
				label: same.length > 1 ? `${widget.title} ${same.indexOf(widget) + 1}` : widget.title,
				onSelect: () => dropDashboardEntry(dashboardId, dragged, { paneId: widget.id }),
			},
		];
	});
}

/** Edit and delete one of the dashboard's computed entries */
export function computedMenuItems(dashboardId: string, name: string): MenuAction[] {
	return [
		{
			label: 'Edit computed entry',
			onSelect: () => {
				const definition = getComputedEntries(dashboardId).get(name);
				if (definition) {
					editComputed(name, definition.formula, definition.unit);
				}
			},
		},
		{ label: 'Delete computed entry', onSelect: () => deleteComputed(dashboardId, name) },
	];
}

export function tuneFolderItems(dashboardId: string, path: string, group: EntryDragData['group']): MenuAction[] {
	if (
		!canEditDashboards() ||
		!group ||
		!group.some(({ name }) => {
			const child = getVisibleEntry(name);
			return child !== undefined && liveTunable(child);
		})
	) {
		return [];
	}
	return [
		{
			label: 'Tune folder',
			onSelect: () => addDashboardWidget(dashboardId, createWidget({ id: 'tuning' }, [`${path}/*`])),
		},
	];
}

function entryRef(entry: Entry): ResourceRef {
	const source = entrySource(entry, getSources());
	if (!source) {
		throw new Error('This entry’s source was closed or hidden.');
	}
	return { type: 'entry', source: sourceRef(source), name: entry.name };
}

function entryRequest(dashboardId: string, intent: string, entry: Entry, widget?: string): IntentRequest {
	return {
		type: 'intent',
		intent,
		target: { type: 'entry', entry },
		getRef: () => entryRef(entry),
		widget,
		dashboardId,
		interactive: true,
	};
}

const studioIntents = Object.values(intentCommands);

/** The commands that do an intent, Studio's own first */
function intentMatches({ intent, target }: IntentRequest): RegisteredCommand[] {
	return [...studioIntents, ...availableCommands()].filter((command) => command.handles(intent, target));
}

/** Shows an entry in its usual widget, or with an extension's command if Studio has no widget for it */
export function addEntryAction(dashboardId: string, entry: Entry | undefined, editable: boolean) {
	if (!editable || !entry) {
		return undefined;
	}
	const request = entryRequest(dashboardId, 'visualize', entry);
	const matches = intentMatches(request);
	return matches.length > 0 ? () => runIntent(matches, request, 'Visualize with') : undefined;
}

/** Extension commands for an entry that nothing else in its menu runs */
function openWithItems(dashboardId: string, entry: Entry, field: Entry | undefined): MenuEntry[] {
	const shown = field ?? entry;
	// Without a command of Studio's own, extensions' are behind the menu's Visualize and Export
	const elsewhere = new Set([
		...(intentCommands.visualize.handles('visualize', { type: 'entry', entry: shown }) ? [] : ['visualize']),
		...(intentCommands.export.handles('export', { type: 'entry', entry }) ? [] : ['export']),
	]);
	return availableCommands().flatMap((item) => {
		if (item.command.contexts?.includes('entry') === true) {
			return [];
		}
		const requests = (item.command.intents ?? [])
			.filter(({ intent }) => !elsewhere.has(intent))
			.flatMap(({ intent }) => [entry, ...(field ? [field] : [])].map((one) => entryRequest(dashboardId, intent, one)));
		const request = requests.find(({ intent, target }) => item.handles(intent, target));
		return request ? [commandMenuItem(item, request)] : [];
	});
}

function intentMenuItem(request: IntentRequest, matches: RegisteredCommand[], action: MenuAction): MenuEntry {
	if (action.disabled === true || matches.some((item) => !item.manifest) || !matches.some((item) => item.variations)) {
		return action;
	}
	if (matches.length === 1) {
		return commandMenuItem(matches[0]!, request, action.label);
	}
	return { label: action.label, items: matches.map((item) => commandMenuItem(item, request)) };
}

/** Actions for an entry's row, none for groups */
export function entryMenuItems(
	dashboardId: string,
	entry: Entry | undefined,
	field: Entry | undefined,
	add: (() => void) | undefined,
): MenuEntry[] {
	if (!entry) {
		return [];
	}
	const editable = canEditDashboards();
	const supported = entry.kind !== 'unsupported';
	const destinations =
		editable && supported ? widgetDestinationItems(dashboardId, { name: entry.name, field: field?.name }) : [];
	const extensions = add
		? getExtensionWidgets().flatMap((type) => {
				const match = [entry, field].find(
					(item) =>
						item !== undefined &&
						intentCommands.visualize.handles('visualize', { type: 'entry', entry: item }, type.id),
				);
				return match
					? [
							{
								label: type.name,
								onSelect: () =>
									runInteractive(intentCommands.visualize, entryRequest(dashboardId, 'visualize', match, type.id)),
							},
						]
					: [];
			})
		: [];
	const openWith = openWithItems(dashboardId, entry, field);
	const visualizeRequest = entryRequest(dashboardId, 'visualize', field ?? entry);
	const exportRequest = entryRequest(dashboardId, 'export', entry);
	const exporters = intentMatches(exportRequest).filter(({ manifest }) => manifest);
	const embeddedFormat = embeddedLogFormat(entry.type);
	const source = entrySource(entry, getSources());
	const exported = intentCommands.export.handles('export', exportRequest.target);
	return [
		...(editable
			? [
					intentMenuItem(visualizeRequest, intentMatches(visualizeRequest), {
						label: liveTunable(entry) ? 'Tune' : supported || !add ? 'Add to dashboard' : 'Visualize',
						disabled: !add,
						onSelect: () => add?.(),
					}),
				]
			: []),
		...(extensions.length > 0 ? [{ label: 'Show in extension widget…', items: extensions }] : []),
		...(destinations.length > 0 ? [{ label: 'Add to widget…', items: destinations }] : []),
		...(openWith.length > 0 ? [{ label: 'Open with…', items: openWith }] : []),
		{ label: 'Copy name', onSelect: () => void navigator.clipboard.writeText(entry.name) },
		{ label: 'Copy value', disabled: !supported, onSelect: () => copyValue(entry) },
		...(editable && entry instanceof ComputedEntry && !entry.defined && entry.formula !== undefined
			? [
					{
						label: 'Copy as new computed entry',
						onSelect: () => newComputed({ copyOf: entry.name, formula: entry.formula }),
					},
				]
			: []),
		...(editable && entry instanceof ComputedEntry && entry.defined
			? ['separator' as const, ...computedMenuItems(dashboardId, entry.name)]
			: []),
		...commandMenu({ type: 'entry', dashboardId, name: entry.name, source: source && sourceId(source) }),
		...(embeddedFormat === undefined
			? []
			: [
					{
						label: 'Export original log',
						disabled: !exported,
						onSelect: () =>
							runInteractive(intentCommands.export, exportRequest, `Couldn’t export ${embeddedLogName(entry)}`),
					},
				]),
		...(exporters.length > 0 && !exported
			? [
					intentMenuItem(exportRequest, exporters, {
						label: 'Export',
						onSelect: () => runIntent(exporters, exportRequest, 'Export with'),
					}),
				]
			: []),
		'separator',
	];
}

export function deviceMenuItems(path: string, navigate: ReturnType<typeof useNavigate>): MenuEntry[] {
	const target = !embedded && !isMobileLayout() && path.includes('/Phoenix6/') ? deviceTarget(path) : undefined;
	const items: MenuEntry[] = [];
	if (target) {
		items.push({
			label: 'Edit device name…',
			onSelect: () => {
				const projects = getRobotProjects();
				const robot =
					projects.length === 1 ? projects[0]?.name : projects.find((project) => project.name === target.robot)?.name;
				const { bus, id, type } = target.device;
				void navigate({ to: '/robot-editor', search: { robot, devices: true, target: `${bus}/${type}-${id}` } });
			},
		});
	}
	return items;
}

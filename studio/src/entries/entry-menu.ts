import { entrySource } from './entry-sources';
import { commandMenu } from '@/extensions/commands';
import { sourceId, getSource, getSources } from '@/data/source-store';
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
import { toastManager } from '@/components/toast';
import { deleteComputed, editComputed, newComputed } from '@/computed/editing';
import { getComputedEntries } from '@/dashboards/computed';
import { ComputedEntry } from '@/data/computed-entry';
import { type Entry, getVisibleEntry } from '@/data/data-store';
import { saveFileAs } from '@/data/export-live';
import { formatValueForCopy } from '@/data/format-value';
import { embeddedLogFormat } from '@/data/samples';
import { droppedEntryName, type EntryDragData } from '@/entries/drag';
import { panes } from '@doglog/dashboards/panes/layout';
import { getCursorTime } from '@/timeline/timeline';
import { createWidget, boundEntryCount, entryLimit, widgetBindings } from '@doglog/dashboards/widgets/bindings';
import { optionValues } from '@doglog/dashboards/widgets/options';
import { defaultWidget, getWidgetType, liveTunable } from '@/widgets/registry';
import { acceptsEntry, acceptsDrop, widgetTitle } from '@doglog/dashboards/widgets/widget-definition';

/** Copies the value at the cursor, read when chosen since rows don't re-render as the cursor moves */
function copyValue(entry: Entry): void {
	const time = getCursorTime();
	const value = time === undefined ? undefined : entry.samples.valueAt(time);
	if (value !== undefined) {
		void navigator.clipboard.writeText(formatValueForCopy(value));
	}
}

/** Save the file of a log embedded in an entry, named after the open log and the entry, ex. `qual12_Hoot.hoot` */
async function exportEmbeddedLog(entry: Entry, bytes: Uint8Array<ArrayBuffer>, format: string): Promise<void> {
	const timeBase = getSource();
	const logName = timeBase?.type === 'log' ? timeBase.fileName.replace(/\.[^.]*$/u, '') : undefined;
	const entryName = entry.name.slice(entry.name.lastIndexOf('/') + 1);
	const name = `${logName === undefined ? '' : `${logName}_`}${entryName}.${format}`;
	try {
		await saveFileAs(new Blob([bytes]), name, { name: `.${format} log`, extensions: [format] }, `Exported ${name}`);
	} catch (error) {
		toastManager.add({ type: 'error', title: `Couldn’t export ${name}`, description: String(error) });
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

export function addEntryAction(dashboardId: string, entry: Entry | undefined, editable: boolean) {
	const widget = editable && entry ? defaultWidget(entry) : undefined;
	return widget && (() => addDashboardWidget(dashboardId, widget));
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
				const match = acceptsEntry(type, entry) ? entry : field && acceptsEntry(type, field) ? field : undefined;
				return match
					? [{ label: type.name, onSelect: () => addDashboardWidget(dashboardId, createWidget(type, [match.name])) }]
					: [];
			})
		: [];
	const embeddedFormat = embeddedLogFormat(entry.type);
	const source = entrySource(entry, getSources());
	const { embeddedLog } = entry;
	return [
		...(editable
			? [{ label: liveTunable(entry) ? 'Tune' : 'Add to dashboard', disabled: !add, onSelect: () => add?.() }]
			: []),
		...(extensions.length > 0 ? [{ label: 'Show in extension widget…', items: extensions }] : []),
		...(destinations.length > 0 ? [{ label: 'Add to widget…', items: destinations }] : []),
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
						disabled: !embeddedLog,
						onSelect: () => void (embeddedLog && exportEmbeddedLog(entry, embeddedLog, embeddedFormat)),
					},
				]),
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

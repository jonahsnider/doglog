import { getSource, sourceState } from '@/data/source-store';
import { remoteId } from '@/relay/state';
import { graphRoles } from '@doglog/dashboards/widgets/graph/roles';
import { getExtensionWidgets, useExtensionWidgets } from '@/extensions/registration';
import { embedded } from '@/embed/mode';
import { FieldEntry } from '@/data/field-entry';
import { lazy } from 'react';
import { createWidget } from '@doglog/dashboards/widgets/bindings';
import type { Entry } from '@/data/data-store';
import type { Widget } from '@doglog/dashboards/panes/layout';
import { Camera } from '@/widgets/camera/camera';
import { cameraOptions } from '@/widgets/camera/camera-option';
import { Console } from '@/widgets/console/console';
import { Controller } from '@/widgets/controller/controller';
import { controllerOptions } from '@/widgets/controller/options';
import { controllerPort, controllerTypeId } from '@doglog/dashboards/widgets/controller/ports';
import { widgetDefinitions } from '@doglog/dashboards/widgets/definitions';
import { withDeviceOptions } from '@/widgets/device-options';
import { Field } from '@/widgets/field/field';
import { fieldOptions } from '@/widgets/field/options';
import { fieldRoles } from '@doglog/dashboards/widgets/field/roles';
import { Graph } from '@/widgets/graph/graph';
import { Histogram } from '@/widgets/histogram/histogram';
import { widgetIcons } from '@/widgets/icons';
import { colorChannelMax } from '@doglog/dashboards/widgets/leds';
import { Leds, LedColumns } from '@/widgets/leds/leds';
import { robotOptionParts } from '@/widgets/robot/robot-option';
import { Swerve } from '@/widgets/swerve/swerve';
import { swerveRoles } from '@doglog/dashboards/widgets/swerve/roles';
import { TableWidget } from '@/widgets/table/table';
import { ValueWidget } from './value/value';
import { isDriverDisplay } from './value/display';
import { Video } from '@/widgets/video/video';
import { videoOptions } from '@/widgets/video/video-options';
import { tuningRoles } from '@doglog/dashboards/widgets/tuning';
import { recordedEntryName, withoutNtPrefix } from '@doglog/dashboards/data/entry-names';
import { consoleEntryNames, type WidgetTypeId } from '@doglog/dashboards/widgets/widget-info';
import type { WidgetType } from '@/widgets/widget-type';

/** A widget type's definition with its icon, see `@/widgets/definitions` */
function definition(id: WidgetTypeId) {
	return { ...widgetDefinitions[id], icon: widgetIcons[id] };
}

const loadRobot = async () => ({ default: (await import('@/widgets/robot/robot')).Robot });
const loadNotepad = async () => ({ default: (await import('@/widgets/notepad/notepad')).Notepad });
const loadTuning = async () => ({ default: (await import('@/tuning/tuning-widget')).TuningWidget });

/**
 * The widget picker fills each row from left to right. Keep these pairs together:
 * - Graph and Field come first because they're the most used.
 * - Robot and Swerve show how mechanisms move.
 * - Histogram and Table help compare many samples, grouped by value or listed by time.
 * - Value and Console let you read individual values and messages directly.
 * - Camera and Video show live and recorded footage.
 * - Controller and LEDs show device inputs and outputs.
 *
 * Always put Notepad last.
 */
export const allWidgetTypes: readonly WidgetType[] = [
	{ ...definition('graph'), hotkey: 'G', component: Graph },
	{ ...definition('field'), hotkey: 'F', rendersEmpty: true, options: fieldOptions, component: Field },
	{
		...definition('robot'),
		hotkey: 'R',
		rendersEmpty: true,
		options: withDeviceOptions(widgetDefinitions.robot, { robot: robotOptionParts }),
		preload: loadRobot,
		component: lazy(loadRobot),
	},
	{
		...definition('swerve'),
		hotkey: 'S',
		options: withDeviceOptions(widgetDefinitions.swerve, { robot: robotOptionParts }),
		component: Swerve,
	},
	{ ...definition('histogram'), hotkey: 'H', component: Histogram },
	{ ...definition('table'), hotkey: 'T', component: TableWidget },
	{ ...definition('value'), component: ValueWidget },
	{ ...definition('console'), hotkey: 'C', component: Console },
	{ ...definition('camera'), rendersEmpty: true, options: cameraOptions, component: Camera },
	{ ...definition('video'), hotkey: 'V', rendersEmpty: true, options: videoOptions, component: Video },
	{ ...definition(controllerTypeId), rendersEmpty: true, options: controllerOptions, component: Controller },
	{
		...definition('leds'),
		hotkey: 'L',
		options: withDeviceOptions(widgetDefinitions.leds, { columns: { control: LedColumns }, start: { dropdown: true } }),
		component: Leds,
	},
	{
		...definition('tuning'),
		roles: (entry) => (entry instanceof FieldEntry ? [] : tuningRoles(entry)),
		rendersEmpty: true,
		preload: loadTuning,
		component: lazy(loadTuning),
	},
	{
		...definition('notepad'),
		hotkey: 'N',
		rendersEmpty: true,
		preload: loadNotepad,
		component: lazy(loadNotepad),
	},
];

/** Public embeds have no live connection. The native app renders Tuning here and Notepad itself. */
export const widgetTypes = embedded
	? allWidgetTypes.filter(
			(type) => type.id !== 'notepad' && (type.id !== 'tuning' || import.meta.env.VITE_DOGLOG_IOS_RENDERER === '1'),
		)
	: allWidgetTypes;

export function useWidgetTypes(): readonly WidgetType[] {
	const extensions = useExtensionWidgets();
	return extensions.length > 0 ? [...widgetTypes, ...extensions] : widgetTypes;
}

export function findWidgetType(types: readonly WidgetType[], id: string): WidgetType | undefined {
	return types.find((type) => type.id === id);
}

export function getWidgetType(id: string): WidgetType | undefined {
	return findWidgetType(id.includes('/') ? getExtensionWidgets() : widgetTypes, id);
}

export function liveTunable(entry: Entry): boolean {
	const source = getSource();
	return (
		source?.type === 'live' &&
		remoteId(source.host) === undefined &&
		sourceState.liveData?.entries.get(entry.name) === entry &&
		tuningRoles(entry).length > 0
	);
}

export function defaultWidgetTypeId(entry: Entry): string {
	if (liveTunable(entry)) {
		return 'tuning';
	}
	if (entry.kind === 'string' && isDriverDisplay(entry.name)) {
		return 'value';
	}
	if (entry.kind === 'string' && consoleEntryNames.includes(recordedEntryName(withoutNtPrefix(entry.name)))) {
		return 'console';
	}

	if (colorChannelMax(entry.type) !== undefined) {
		return 'leds';
	}

	if (graphRoles(entry).length > 0) {
		return 'graph';
	}

	const swerveRole = swerveRoles(entry)[0]?.id;
	if (swerveRole === 'states' || swerveRole === 'positions') {
		return 'swerve';
	}

	if (entry.kind === 'mechanism2d') {
		return 'robot';
	}

	if (fieldRoles(entry).length > 0) {
		return 'field';
	}

	return 'table';
}

/** The widget an entry is shown in when it's added without choosing a widget, bound to only that entry. `undefined` for unsupported entries. */
export function defaultWidget(entry: Entry): Widget | undefined {
	if (entry.kind === 'unsupported') {
		return undefined;
	}

	const port = controllerPort(entry.name);
	if (port !== undefined) {
		return createWidget(getWidgetType(controllerTypeId)!, [], { controller: String(port) });
	}

	return createWidget(getWidgetType(defaultWidgetTypeId(entry))!, [entry.name]);
}

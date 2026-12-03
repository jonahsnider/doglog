import { embedded } from '@/embed/mode';
import SlidersHorizontalIcon from 'lucide-react/icons/sliders-horizontal';
import { lazy } from 'react';
import { createWidget } from '@/widgets/bindings';
import type { Entry } from '@/data/data-store';
import type { Widget } from '@/panes/layout';
import { cameraOption } from '@/widgets/camera/camera-option';
import { inferPartRole } from '@/widgets/config-bindings';
import { Console } from '@/widgets/console/console';
import { Controller } from '@/widgets/controller/controller';
import { controllerPort } from '@/widgets/controller/data';
import { controllerOptionFromEntry, controllerOptions, controllerTypeId } from '@/widgets/controller/options';
import { Field } from '@/widgets/field/field';
import { fieldOptions } from '@/widgets/field/options';
import { fieldConnects, fieldRoles, inferFieldRole } from '@/widgets/field/roles';
import { Graph } from '@/widgets/graph/graph';
import { Histogram } from '@/widgets/histogram/histogram';
import { widgetIcons } from '@/widgets/icons';
import { graphRoles, inferGraphRole } from '@/widgets/graph/roles';
import { robotOption } from '@/widgets/robot/robot-option';
import { robotRoles, viewOption } from '@/widgets/robot/roles';
import { Swerve } from '@/widgets/swerve/swerve';
import { swerveRoles } from '@/widgets/swerve/data';
import { TableWidget } from '@/widgets/table/table';
import { videoOptions } from '@/widgets/video/video-options';
import { arrayLayouts, inferArrayLayout, isTunable } from '@/tuning/tunables';
import { type WidgetInfo, widgetInfos, widgetOptions, type WidgetTypeId } from '@/widgets/widget-info';
import type { WidgetType } from '@/widgets/widget-type';

/** The parts of a widget type agents and link previews know about too, see `@/widgets/widget-info` */
function info(
	id: WidgetTypeId,
): Pick<WidgetType, 'id' | 'name' | 'icon' | 'accepts' | 'options' | 'defaultEntryNames' | 'title'> {
	const { name, accepts, options, defaultEntryNames, title }: WidgetInfo = widgetInfos.find(
		(other) => other.id === id,
	)!;
	return { id, name, icon: widgetIcons[id], accepts, options, defaultEntryNames, title };
}

const loadRobot = async () => ({ default: (await import('@/widgets/robot/robot')).Robot });
const loadNotepad = async () => ({ default: (await import('@/widgets/notepad/notepad')).Notepad });
const loadVideo = async () => ({ default: (await import('@/widgets/video/video')).Video });
const loadCamera = async () => ({ default: (await import('@/widgets/camera/camera')).Camera });
const loadTuning = async () => ({ default: (await import('@/tuning/tuning-widget')).TuningWidget });

const tunableRoles = [{ id: 'tunable', label: 'Tunable' }] as const;

/** The Tuning page's tuning pane, kept out of the widget picker so it's the only place Studio writes to the robot */
export const tuningWidgetType: WidgetType = {
	id: 'tuning',
	name: 'Tuning',
	icon: SlidersHorizontalIcon,
	accepts: ['number', 'boolean', 'string', 'number[]', 'boolean[]', 'string[]'],
	// Arrays pick how they're edited, see `arrayLayouts`
	roles: (entry) => {
		if (!isTunable(entry)) {
			return [];
		}
		return entry.type.endsWith('[]') ? arrayLayouts : tunableRoles;
	},
	inferRole: (_roles, _earlier, entry) => (entry.type.endsWith('[]') ? inferArrayLayout(entry) : undefined),
	rendersEmpty: true,
	preload: loadTuning,
	component: lazy(loadTuning),
};

/**
 * Every widget type, in the order they're listed in the widget picker.
 * Most used first, in related pairs since the empty pane's picker is two columns (ex. Robot next to Swerve).
 */
const allWidgetTypes: readonly WidgetType[] = [
	{
		...info('graph'),
		hotkey: 'G',
		roles: graphRoles,
		inferRole: inferGraphRole,
		component: Graph,
	},
	{
		...info('field'),
		hotkey: 'F',
		roles: fieldRoles,
		inferRole: inferFieldRole,
		connects: fieldConnects,
		rendersEmpty: true,
		options: fieldOptions,
		component: Field,
	},
	{
		...info('robot'),
		hotkey: 'R',
		roles: robotRoles,
		inferRole: inferPartRole,
		rendersEmpty: true,
		options: [viewOption, robotOption],
		preload: loadRobot,
		component: lazy(loadRobot),
	},
	{ ...info('swerve'), hotkey: 'S', roles: swerveRoles, options: [robotOption], component: Swerve },
	{ ...info('histogram'), hotkey: 'H', component: Histogram },
	{ ...info('table'), hotkey: 'T', component: TableWidget },
	{ ...info('console'), hotkey: 'C', component: Console },
	{
		...info(controllerTypeId),
		rendersEmpty: true,
		options: controllerOptions,
		optionFromEntry: controllerOptionFromEntry,
		component: Controller,
	},
	{
		...info('video'),
		hotkey: 'V',
		rendersEmpty: true,
		options: videoOptions,
		preload: loadVideo,
		component: lazy(loadVideo),
	},
	{
		...info('camera'),
		rendersEmpty: true,
		options: [cameraOption, widgetOptions.camera.rotation],
		preload: loadCamera,
		component: lazy(loadCamera),
	},
	{
		...info('notepad'),
		hotkey: 'N',
		rendersEmpty: true,
		preload: loadNotepad,
		component: lazy(loadNotepad),
	},
];

/** Embeds don't offer the notepad, see the embedding spec */
export const widgetTypes = embedded ? allWidgetTypes.filter((type) => type.id !== 'notepad') : allWidgetTypes;

export function getWidgetType(id: string): WidgetType | undefined {
	return id === tuningWidgetType.id ? tuningWidgetType : widgetTypes.find((type) => type.id === id);
}

function defaultWidgetTypeId(entry: Entry): string {
	if (entry.kind === 'string' && (entry.name === '/console' || entry.name === '/messages')) {
		return 'console';
	}

	if (entry.kind === 'number' || entry.kind === 'string' || entry.kind === 'boolean') {
		return 'graph';
	}

	if (swerveRoles(entry)[0]?.id === 'states') {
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

import { tuningRoles, inferArrayLayout } from './tuning.ts';
// Every widget type's definition: its entries, roles, and options, the same wherever dashboards are edited. Studio adds
// how each is drawn and the parts of its options that use the device, see `studio/src/widgets/registry.ts`.
import { inferPartRole, isListedBinding, partOf } from './config-bindings.ts';
import { controllerOptionFromEntry, controllerTypeId, freeControllerPorts } from './controller/ports.ts';
import { fieldConnects, fieldRoles, inferFieldRole, is3dRole } from './field/roles.ts';
import { graphRoles, inferGraphRole } from './graph/roles.ts';
import { colorChannelMax } from './leds.ts';
import { robotRoles } from './robot/roles.ts';
import { swerveRoles } from './swerve/roles.ts';
import { isAbsolutePath } from './video/paths.ts';
import { extendOptions, type WidgetDefinition, type WidgetOptionDefinition } from './widget-definition.ts';
import { getWidgetInfo, widgetRoles, type WidgetTypeId } from './widget-info.ts';

type OptionParts = Partial<Pick<WidgetOptionDefinition, 'infer' | 'initial' | 'fromAgent'>>;

function define(
	id: WidgetTypeId,
	parts: Omit<Partial<WidgetDefinition>, 'options'> = {},
	options: Readonly<Record<string, OptionParts>> = {},
): WidgetDefinition {
	const { name, accepts, defaultEntryNames, title, options: infos } = getWidgetInfo(id)!;
	return { id, name, accepts, defaultEntryNames, title, options: extendOptions(infos, options), ...parts };
}

export const widgetDefinitions = {
	graph: define('graph', { roles: graphRoles, inferRole: inferGraphRole }),
	field: define(
		'field',
		{ roles: fieldRoles, inferRole: inferFieldRole, connects: fieldConnects },
		{
			// Parts and mechanisms are only drawn in 3D, not counting the parts listed from the robots' configs
			view: {
				infer: (bindings) =>
					bindings.some(({ id, role }) => !isListedBinding(id) && is3dRole(role?.id)) ? '3d' : undefined,
			},
			// Keep logged +X pointing right in landscape or down in portrait, in either coordinate convention
			orientation: {
				infer: (_, earlier, mobile) =>
					`${earlier['coordinates'] === 'center' ? 'red' : 'blue'}-${mobile ? 'top' : 'left'}`,
			},
		},
	),
	robot: define(
		'robot',
		{ roles: robotRoles, inferRole: inferPartRole },
		{
			// 2D when the only entry is a mechanism, not counting the parts listed from the robot's config
			view: {
				infer: (bindings) => {
					const own = bindings.filter(({ id }) => partOf(id) === undefined);
					return own.length === 1 && own[0]?.entry?.kind === 'mechanism2d' ? '2d' : '3d';
				},
			},
		},
	),
	swerve: define('swerve', { roles: swerveRoles }),
	histogram: define('histogram'),
	table: define('table'),
	value: define('value'),
	console: define('console'),
	controller: define(
		controllerTypeId,
		{ optionFromEntry: controllerOptionFromEntry },
		// Controllers no other controller widget shows, so adding them shows the driver's controller, then the operator's
		{ controller: { initial: (layout) => String(freeControllerPorts(layout)[0] ?? 0) } },
	),
	video: define(
		'video',
		{},
		{
			video: {
				fromAgent: (value) => {
					if (isAbsolutePath(value)) {
						throw new Error(
							"Only the desktop app can open videos by path. Set the file's name, and ask the user to choose the file in the widget.",
						);
					}
					return value;
				},
			},
		},
	),
	camera: define('camera'),
	tuning: define('tuning', {
		roles: tuningRoles,
		inferRole: (_roles, _earlier, entry) => (entry.type.endsWith('[]') ? inferArrayLayout(entry) : undefined),
	}),
	notepad: define('notepad'),
	leds: define('leds', {
		roles: (entry) =>
			entry.kind === 'string[]' || colorChannelMax(entry.type) !== undefined ? [widgetRoles.leds.strip] : [],
	}),
} satisfies Record<WidgetTypeId, WidgetDefinition>;

const byId = new Map<string, WidgetDefinition>(Object.entries(widgetDefinitions));

export function getWidgetDefinition(id: string): WidgetDefinition | undefined {
	return byId.get(id);
}

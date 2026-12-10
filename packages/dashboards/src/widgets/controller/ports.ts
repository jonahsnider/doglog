// Which Driver Station controller port entries and controller widgets are for
import { withoutNtPrefix } from '../../data/entry-names.ts';
import { type PaneNode, panes } from '../../panes/layout.ts';
import { pickedOption } from '../options.ts';
import { controllerPorts, type WidgetTypeId, widgetOptions } from '../widget-info.ts';

export const controllerTypeId = 'controller' satisfies WidgetTypeId;

/** AdvantageKit's prefixes for a controller's entries, in a log and over NetworkTables */
export const advantageKitPrefixes = ['/DriverStation/Joystick', '/AdvantageKit/DriverStation/Joystick'];

export const wpilibPrefix = '/DS:joystick';

/** The controller port an entry belongs to, ex. 2 for `/DS:joystick2/axes`, `undefined` for other entries */
export function controllerPort(name: string): number | undefined {
	const bare = withoutNtPrefix(name);
	for (const prefix of [...advantageKitPrefixes, wpilibPrefix]) {
		const match = bare.startsWith(prefix) ? /^([0-5])\//u.exec(bare.slice(prefix.length)) : null;
		if (match) {
			return Number(match[1]);
		}
	}
	return undefined;
}

/** The ports no controller widget in `layout` shows, in order */
export function freeControllerPorts(layout: PaneNode): number[] {
	const option = widgetOptions.controller.controller;
	const shown = new Set(
		panes(layout).flatMap(({ widget }) =>
			widget?.type === controllerTypeId ? [pickedOption(widget, option) ?? option.default] : [],
		),
	);
	return controllerPorts.filter((port) => !shown.has(String(port)));
}

/** Shows the controller of an entry dropped on a controller widget, see `WidgetDefinition.optionFromEntry` */
export function controllerOptionFromEntry(name: string): { id: string; value: string } | undefined {
	const port = controllerPort(name);
	return port === undefined ? undefined : { id: widgetOptions.controller.controller.id, value: String(port) };
}

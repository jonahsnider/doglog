import { widgetOptions } from '@doglog/dashboards/widgets/widget-info';
import type { OptionValues } from '@doglog/dashboards/widgets/widget-definition';
import type { FieldSize } from './geometry';
/** Where the default view looks from for each orientation, the 2D view's bottom edge, in radians from +X */
const azimuths: Readonly<Record<string, number>> = {
	'blue-left': -Math.PI / 2,
	'red-left': Math.PI / 2,
	'blue-top': 0,
	'red-top': Math.PI,
};

const defaultFov = Number(widgetOptions.field.fov.default);

/** The field the scene draws, of `size`, seen from the orientation and field of view in the widget's options */
export function sceneField(options: OptionValues, { length, width }: FieldSize) {
	return {
		length,
		width,
		azimuth: azimuths[options['orientation'] ?? ''] ?? -Math.PI / 2,
		fov: Number(options['fov']) || defaultFov,
	};
}

import { createAtom } from '@tanstack/store';
import { getEntry } from '@/data/data-store';
import { getSource } from '@/data/source-store';
import { getSourceYear } from '@/timeline/shifts';
import { getLastRobot } from '@/three/robot-projects';
import { panes, type PaneNode } from '@doglog/dashboards/panes/layout';
import { widgetBindings } from '@doglog/dashboards/widgets/bindings';
import { orientedField, wpilibCoordinates, xAxisAngle } from '@/widgets/field/geometry';
import { widgetDefinitions } from '@doglog/dashboards/widgets/definitions';
import { withDeviceOptions } from '@/widgets/device-options';
import { FieldOfView } from '@/widgets/field/field-of-view';
import { extensionSeasons, fieldSeason, fieldSeasons } from '@/widgets/field/seasons';
import { optionValues } from '@doglog/dashboards/widgets/options';
import type { WidgetTypeId } from '@doglog/dashboards/widgets/widget-info';

/**
 * Where robots publish their WPILib version: WPILib's NetworkTables topic, and AdvantageKit's system stats (27.0.0-alpha-7
 * onward) in its log and over NetworkTables
 */
const wpilibVersionNames = [
	'/Robot/WPILibVersion',
	'/SystemStats/Versions/WPILib',
	'/AdvantageKit/SystemStats/Versions/WPILib',
];

/** The WPILib version the robot published, in a log or a live session */
function wpilibVersion(): unknown {
	return wpilibVersionNames
		.map((name) => getEntry(name))
		.find((entry) => entry !== undefined)
		?.samples.valueAt(Infinity);
}

const extensionChoices = createAtom(() => (extensionSeasons.get() ?? []).map(({ id, name }) => ({ id, label: name })));

export const fieldOptions = withDeviceOptions(widgetDefinitions.field, {
	// Years without a season's field use the default, the newest season
	season: {
		dropdown: true,
		infer: () => {
			const source = getSource();
			const year = source && getSourceYear(source);
			return fieldSeasons.some((season) => season.year === year) ? String(year) : undefined;
		},
		moreChoices: extensionChoices,
	},
	coordinates: { infer: () => wpilibCoordinates(wpilibVersion()) },
	orientation: { dropdown: true },
	fov: { control: FieldOfView },
	// Picked per robot in the legend, this is what they start as, so it has no control
	robot: { initial: getLastRobot },
});

/**
 * Where logged +X points on the first field widget in `layout` showing `entryName` or an entry it's a field of, ex.
 * `/Drive/Pose` for `/Drive/Pose/rotation` (see `xAxisAngle()`), so other widgets can turn to match it. `undefined`
 * when no field widget shows it.
 */
export function fieldXAxisAngle(layout: PaneNode, entryName: string, mobile: boolean): number | undefined {
	const widget = panes(layout).find(
		(pane) =>
			pane.widget?.type === ('field' satisfies WidgetTypeId) &&
			widgetBindings(pane.widget).some(({ name }) => entryName === name || entryName.startsWith(`${name}/`)),
	)?.widget;
	if (widget === undefined) {
		return undefined;
	}
	// None of these options are inferred from bindings
	const options = optionValues({ options: fieldOptions }, widget, [], mobile);
	const season = fieldSeason(options['season']);
	return (
		season &&
		xAxisAngle(
			orientedField(options['orientation'], season),
			options['coordinates'] === 'center' ? 'center' : 'blue-wall',
		)
	);
}

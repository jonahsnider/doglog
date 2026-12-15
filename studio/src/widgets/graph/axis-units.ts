import type { UnitPreferences } from '@doglog/dashboards/data/unit-preferences';
import { convertUnit, inferUnit, parseUnit, sameDimension, type Unit } from '@doglog/dashboards/data/units';
import { graphSection } from '@doglog/dashboards/widgets/graph/roles';
import { isPoseField, preferredTargets } from '@/preferred-units';
import type { WidgetBinding } from '@/widgets/widget-type';

/** How a plotted entry's values are shown: converted to its axis's unit, labeled with the unit they're shown in */
export type SeriesUnit = { convert: (value: number) => number; label: string | undefined; turn?: number };

const asLogged: SeriesUnit = { convert: (value) => value, label: undefined };
const meters = parseUnit('m')!;
const rotation = parseUnit('rot')!;

/** Fold each sample independently. Unwrapping would instead accumulate turns across samples. */
export function wrapAngle(value: number, turn: number, signed: boolean): number {
	const remainder = value % turn;
	const min = signed ? -turn / 2 : 0;
	if (remainder < min) {
		return remainder + turn;
	}
	if (remainder >= min + turn) {
		return remainder - turn;
	}
	return remainder === 0 ? 0 : remainder;
}

/** Each axis follows its first entry's dimension. Keep all distances on a pose axis comparable in meters. */
export function seriesUnits(
	plotted: readonly Pick<WidgetBinding, 'entry' | 'role' | 'id'>[],
	preferences: UnitPreferences,
	angleWrap?: string,
): {
	units: ReadonlyMap<string, SeriesUnit>;
	axes: Readonly<Record<'y' | 'y2', string | undefined>>;
} {
	const targets = preferredTargets(preferences);
	const poseAxes = new Set<string>();
	const entries = plotted.map(({ id, role, entry }) => {
		const axis: 'y' | 'y2' = graphSection(role) === 'right' ? 'y2' : 'y';
		const unit = entry && inferUnit(entry);
		if (isPoseField(entry) && unit && sameDimension(unit, meters)) {
			poseAxes.add(axis);
		}
		return { id, axis, unit, entry };
	});
	function preferred(axis: string, unit: Unit) {
		if (poseAxes.has(axis) && sameDimension(unit, meters)) {
			return meters;
		}
		return targets.find((target) => sameDimension(unit, target)) ?? unit;
	}
	function firstUnit(axis: string) {
		const unit = entries.find((item) => item.axis === axis && item.entry !== undefined)?.unit;
		return unit && preferred(axis, unit);
	}
	const axes = { y: firstUnit('y'), y2: firstUnit('y2') };
	const units = new Map<string, SeriesUnit>();
	for (const { id, axis, unit } of entries) {
		if (!unit) {
			units.set(id, asLogged);
			continue;
		}
		const first = axes[axis];
		const target = first && sameDimension(unit, first) ? first : preferred(axis, unit);
		const convert = (value: number) => convertUnit(value, unit, target);
		if ((angleWrap === 'signed' || angleWrap === 'positive') && sameDimension(target, rotation)) {
			const turn = convertUnit(1, rotation, target);
			units.set(id, {
				convert: (value) => wrapAngle(convert(value), turn, angleWrap === 'signed'),
				label: target.label,
				turn,
			});
		} else {
			units.set(id, { convert, label: target.label });
		}
	}
	return { units, axes: { y: axes.y?.label, y2: axes.y2?.label } };
}

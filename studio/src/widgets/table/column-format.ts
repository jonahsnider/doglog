import { convertUnit, inferUnit, isLength, sameDimension, type Unit } from '@doglog/dashboards/data/units';
import type { Entry } from '@/data/data-store';
import { formatValue, type ValueFormatter } from '@/data/format-value';
import { isPoseField } from '@/preferred-units';

export type ColumnFormat = ValueFormatter & { label: string | undefined; targets: readonly Unit[] };

/** The unit a numeric entry is in and the one it's shown in, or `undefined` if it has none */
export function displayUnit(entry: Entry, targets: readonly Unit[]): { unit: Unit; target: Unit } | undefined {
	const unit = inferUnit(entry);
	if (!unit) {
		return undefined;
	}
	const target =
		isPoseField(entry) && isLength(unit) ? unit : (targets.find((candidate) => sameDimension(unit, candidate)) ?? unit);
	return { unit, target };
}

/** A number in the unit it's shown in */
export function toDisplayUnit(value: number, { unit, target }: { unit: Unit; target: Unit }): number {
	return unit.label === target.label ? value : convertUnit(value, unit, target);
}

/** A leaf's unit goes in its header. In a collapsed struct, each number needs its own label. */
export function columnFormat(
	entry: Entry,
	map: ReadonlyMap<string, Entry> | undefined,
	targets: readonly Unit[],
	nested = false,
): ColumnFormat | undefined {
	if (entry.kind === 'struct' || entry.kind === 'struct[]') {
		const children = new Map<string | number, ColumnFormat | undefined>();
		return {
			targets,
			label: undefined,
			number: formatValue,
			child(key) {
				if (!children.has(key)) {
					const field = map?.get(`${entry.name}/${key}`);
					children.set(key, field && columnFormat(field, map, targets, true));
				}
				return children.get(key);
			},
		};
	}
	if (entry.kind !== 'number' && entry.kind !== 'number[]') {
		return undefined;
	}
	const units = displayUnit(entry, targets);
	if (!units) {
		return undefined;
	}
	const { target } = units;
	const format: ColumnFormat = {
		targets,
		label: target.label,
		child: () => format,
		number(value) {
			const text = formatValue(toDisplayUnit(value, units));
			return nested ? `${text} ${target.label}` : text;
		},
	};
	return format;
}

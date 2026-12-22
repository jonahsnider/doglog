import { is3dRole } from '@doglog/dashboards/widgets/field/roles';
import { numberField, structField } from '@/data/struct-fields';
import type { Value } from '@/data/samples';
import { type FieldPoint, type FieldCoordinates, type FieldSize, type MeasureTool, toBlueWall } from './geometry';
import type { WidgetBinding } from '@/widgets/widget-type';

export type Position = FieldPoint & { z: number };
export type Endpoint = Position & { binding?: string; name?: string };
export type Mark = { link?: string; from: Endpoint; to: Endpoint; tool: MeasureTool };
export type Target = { point: Endpoint; screen: FieldPoint };
export type Project = (point: Position) => FieldPoint | undefined;

export function components(from: Position, to: Position, coordinates: FieldCoordinates) {
	const sign = coordinates === 'center' ? -1 : 1;
	const x = (to.x - from.x) * sign,
		y = (to.y - from.y) * sign,
		z = to.z - from.z;
	const xy = Math.hypot(x, y);
	return { x, y, z, xy, length: Math.hypot(xy, z) };
}

export function resolvePoint(point: Endpoint, positions: ReadonlyMap<string, Endpoint>) {
	return point.binding === undefined ? point : positions.get(point.binding);
}

export function bindingPoints(
	binding: Pick<WidgetBinding, 'id' | 'role' | 'name'>,
	value: Value,
	coordinates: FieldCoordinates,
	size: FieldSize,
): Endpoint[] {
	if (is3dRole(binding.role?.id) || binding.role?.id === 'shape') {
		return [];
	}
	const array = Array.isArray(value);
	return (array ? value : [value]).flatMap((item: unknown, index: number) => {
		const translation = structField(item, 'translation') ?? item;
		if (structField(translation, 'x') === undefined || structField(translation, 'y') === undefined) {
			return [];
		}
		const xy = toBlueWall({ x: numberField(translation, 'x'), y: numberField(translation, 'y') }, coordinates, size);
		const z = numberField(translation, 'z');
		if (!Number.isFinite(xy.x + xy.y + z)) {
			return [];
		}
		// Array indices don't identify the same object across samples.
		return [
			{ ...xy, z, ...(array ? { name: `${binding.name}[${index}]` } : { binding: binding.id, name: binding.name }) },
		];
	});
}

export function distance(a: FieldPoint, b: FieldPoint) {
	return Math.hypot(a.x - b.x, a.y - b.y);
}

export function nearLine(point: FieldPoint, a: FieldPoint, b: FieldPoint) {
	const dx = b.x - a.x,
		dy = b.y - a.y;
	const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
	return distance(point, { x: a.x + dx * t, y: a.y + dy * t }) < 7;
}

const overlapPixels = 9;

/** Keep all positions selectable, even when several share one dot. Limit comparisons to adjacent cells on dense paths. */
export function visibleTargets(targets: readonly Target[]) {
	const cells = new Map<string, FieldPoint[]>();
	const dots: Target[] = [];
	for (const target of targets) {
		const { screen } = target;
		const x = Math.floor(screen.x / overlapPixels),
			y = Math.floor(screen.y / overlapPixels);
		let hidden = false;
		for (let dx = -1; dx <= 1 && !hidden; dx++) {
			for (let dy = -1; dy <= 1 && !hidden; dy++) {
				const nearby = cells.get(`${x + dx}:${y + dy}`);
				hidden = nearby?.some((other) => distance(other, screen) < overlapPixels) ?? false;
			}
		}
		if (!hidden) {
			const key = `${x}:${y}`;
			cells.set(key, [...(cells.get(key) ?? []), screen]);
			dots.push(target);
		}
	}
	return dots;
}

export function snapTargets(targets: readonly Target[], cursor: FieldPoint, radius: number) {
	const close = targets
		.filter((t) => distance(t.screen, cursor) <= radius)
		.toSorted((a, b) => distance(a.screen, cursor) - distance(b.screen, cursor));
	const first = close[0];
	return first ? close.filter((t) => distance(t.screen, first.screen) < overlapPixels) : [];
}

export const meters = (n: number) => `${n.toFixed(2)} m`;

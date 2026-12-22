import type { Value } from '@/data/samples';
import type { WidgetBinding } from '@/widgets/widget-type';
import { type FieldCoordinates, type FieldPoint, toBlueWall } from './geometry';
import { type Endpoint, type Position, type Project, type Target, bindingPoints, nearLine } from './measurements';
import type { FieldSeason } from './seasons';
import type { FieldTool } from './pencil';
import { fieldWaypoints } from './waypoints';

export type TargetInputs = {
	season: FieldSeason;
	stagedGamePieces: boolean;
	coordinates: FieldCoordinates;
	bindings: readonly WidgetBinding[];
	valueOf: (binding: WidgetBinding) => Value | undefined;
	project: Project;
	linkAnchor?: (item: unknown, role: string | undefined) => Position;
};

export function measurementTargets(
	tool: FieldTool | undefined,
	{ season, stagedGamePieces, coordinates, bindings, valueOf, project, linkAnchor }: TargetInputs,
) {
	const positions = new Map<string, Endpoint>();
	const targets: Target[] = [];
	const primary = new Map<string, Endpoint[]>();
	const anchors = new Map<Endpoint, Position>();
	const add = (point: Endpoint) => {
		if (point.binding !== undefined) {
			positions.set(point.binding, point);
		}
		if (tool !== 'pencil') {
			const screen = project(point);
			if (screen) {
				targets.push({ point, screen });
			}
		}
	};
	if (tool !== undefined && tool !== 'pencil') {
		for (const point of fieldWaypoints(season.year, stagedGamePieces)) {
			add(point);
		}
	}
	for (const binding of tool ? bindings : []) {
		const value = binding.hidden ? undefined : valueOf(binding);
		if (value === undefined) {
			continue;
		}
		const points = bindingPoints(binding, value, coordinates, season);
		primary.set(binding.id, points);
		for (const [index, point] of points.entries()) {
			add(point);
			// Only hit testing uses the visual offset. Measurements use the logged position.
			if (linkAnchor && tool === 'distance' && (binding.sources.length > 0 || point.binding !== undefined)) {
				const anchor = linkAnchor(Array.isArray(value) ? value[index] : value, binding.role?.id);
				anchors.set(point, { ...toBlueWall(anchor, coordinates, season), z: anchor.z });
			}
		}
		if (!linkAnchor) {
			for (const other of binding.others) {
				const comparison = valueOf({ ...binding, entry: other.entry });
				if (comparison === undefined) {
					continue;
				}
				const source = {
					...binding,
					id: `${binding.id}:${other.source.id}`,
					name: `${binding.name} (${other.source.label})`,
				};
				for (const point of bindingPoints(source, comparison, coordinates, season)) {
					add(point);
				}
			}
		}
	}
	const links =
		tool === 'distance'
			? bindings.flatMap((binding) =>
					binding.sources.flatMap((source) => {
						const from = primary.get(source.id)?.[0];
						return from
							? (primary.get(binding.id) ?? []).map((to) => ({
									from,
									to,
									link: `${source.id}:${binding.id}:${to.name}`,
								}))
							: [];
					}),
				)
			: [];
	const findLink = (screen: FieldPoint) =>
		links.find(({ from, to }) => {
			const a = project(anchors.get(from) ?? from),
				b = project(anchors.get(to) ?? to);
			return a !== undefined && b !== undefined && nearLine(screen, a, b);
		});
	return { positions, targets, findLink };
}

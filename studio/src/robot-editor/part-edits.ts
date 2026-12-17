// Changes the Robot editor makes to a robot's parts, keeping their parents and names consistent
import { type NodeReference, nodeTreeOf } from '@doglog/dashboards/three/node-tree';
import type { PartJson, RobotJson } from '@doglog/dashboards/three/project-schema';

type Parts = Record<string, PartJson>;

function withParts(robot: RobotJson, parts: Parts): RobotJson {
	const { parts: _, ...rest } = robot;
	return Object.keys(parts).length === 0 ? rest : { ...rest, parts };
}

/** Each part's name and its JSON changed by `change`, in the config's order */
function mapParts(robot: RobotJson, change: (name: string, part: PartJson) => [string, PartJson] | undefined): Parts {
	return Object.fromEntries(
		Object.entries(robot.parts ?? {}).flatMap(([name, part]) => {
			const changed = change(name, part);
			return changed === undefined ? [] : [changed];
		}),
	);
}

export function addPart(robot: RobotJson, name: string, part: PartJson): RobotJson {
	return withParts(robot, { ...robot.parts, [name]: part });
}

export function updatePart(robot: RobotJson, name: string, update: (part: PartJson) => PartJson): RobotJson {
	return withParts(
		robot,
		mapParts(robot, (key, part) => [key, key === name ? update(part) : part]),
	);
}

/** Rename a part, keeping its place in the config, and the `parent` of the parts riding on it */
export function renamePart(robot: RobotJson, name: string, to: string): RobotJson {
	return withParts(
		robot,
		mapParts(robot, (key, part) => [key === name ? to : key, part.parent === name ? { ...part, parent: to } : part]),
	);
}

/** Delete a part, the parts riding on it ride on its parent instead */
export function deletePart(robot: RobotJson, name: string): RobotJson {
	const parent = robot.parts?.[name]?.parent;
	return withParts(
		robot,
		mapParts(robot, (key, part) =>
			key === name ? undefined : [key, part.parent === name ? { ...part, parent } : part],
		),
	);
}

/** Set a part's nodes, deleting the part when it has none left */
export function setPartNodes(robot: RobotJson, name: string, nodes: readonly NodeReference[]): RobotJson {
	return nodes.length === 0
		? deletePart(robot, name)
		: updatePart(robot, name, (part) => ({ ...part, nodes: nodeTreeOf(nodes) }));
}

/** Set the nodes inside a part's nodes that it leaves to what holds it, see `exclude` */
export function setPartExclusions(robot: RobotJson, name: string, exclude: readonly NodeReference[]): RobotJson {
	return updatePart(robot, name, (part) => ({
		...part,
		exclude: exclude.length === 0 ? undefined : nodeTreeOf(exclude),
	}));
}

/** Move a part's pivot to a point in robot coordinates, keeping its rotation */
export function movePivot(robot: RobotJson, name: string, { x, y, z }: { x: number; y: number; z: number }): RobotJson {
	return updatePart(robot, name, (part) => ({
		...part,
		origin: { ...part.origin, x: round(x), y: round(y), z: round(z) },
	}));
}

/** The parts a part can ride on: the others that don't ride on it */
export function parentChoices(robot: RobotJson, name: string): string[] {
	const parts = robot.parts ?? {};
	const ridesOn = (part: string, on: string): boolean => {
		for (let next: string | undefined = part; next !== undefined; next = parts[next]?.parent) {
			if (next === on) {
				return true;
			}
		}
		return false;
	};
	return Object.keys(parts).filter((part) => !ridesOn(part, name));
}

/** Rounds away float noise, ex. from bounds, to a tenth of a millimeter or degree */
export function round(value: number): number {
	return Number.isInteger(value) ? value : Math.round(value * 10_000) / 10_000;
}

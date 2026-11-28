// Changes the Robot editor makes to a robot's parts, keeping their parents and names consistent
import type { NodeReference, PartJson, RobotJson } from '@/three/project-schema';

function withParts(robot: RobotJson, parts: PartJson[]): RobotJson {
	const { parts: _, ...rest } = robot;
	return parts.length === 0 ? rest : { ...rest, parts };
}

export function addPart(robot: RobotJson, part: PartJson): RobotJson {
	return withParts(robot, [...(robot.parts ?? []), part]);
}

export function updatePart(robot: RobotJson, name: string, update: (part: PartJson) => PartJson): RobotJson {
	return withParts(
		robot,
		(robot.parts ?? []).map((part) => (part.name === name ? update(part) : part)),
	);
}

/** Rename a part, and the `parent` of the parts riding on it */
export function renamePart(robot: RobotJson, name: string, to: string): RobotJson {
	return withParts(
		robot,
		// oxlint-disable-next-line oxc/no-map-spread -- Configs are immutable, each change is a new object for undo
		(robot.parts ?? []).map((part) => ({
			...part,
			name: part.name === name ? to : part.name,
			parent: part.parent === name ? to : part.parent,
		})),
	);
}

/** Delete a part, the parts riding on it ride on its parent instead */
export function deletePart(robot: RobotJson, name: string): RobotJson {
	const parent = robot.parts?.find((part) => part.name === name)?.parent;
	return withParts(
		robot,
		(robot.parts ?? [])
			.filter((part) => part.name !== name)
			// oxlint-disable-next-line oxc/no-map-spread -- Configs are immutable, each change is a new object for undo
			.map((part) => (part.parent === name ? { ...part, parent } : part)),
	);
}

/** Set a part's nodes, deleting the part when it has none left */
export function setPartNodes(robot: RobotJson, name: string, nodes: NodeReference[]): RobotJson {
	return nodes.length === 0 ? deletePart(robot, name) : updatePart(robot, name, (part) => ({ ...part, nodes }));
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
	const parts = robot.parts ?? [];
	const parents = new Map(parts.map((part) => [part.name, part.parent]));
	const ridesOn = (part: string, on: string): boolean => {
		for (let next: string | undefined = part; next !== undefined; next = parents.get(next)) {
			if (next === on) {
				return true;
			}
		}
		return false;
	};
	return parts.filter((part) => !ridesOn(part.name, name)).map((part) => part.name);
}

/** A part name that isn't taken, ex. `Part 2` */
export function newPartName(robot: RobotJson): string {
	const names = new Set((robot.parts ?? []).map(({ name }) => name));
	let number = names.size + 1;
	while (names.has(`Part ${number}`)) {
		number++;
	}
	return `Part ${number}`;
}

/** Rounds away float noise, ex. from bounds, to a tenth of a millimeter or degree */
export function round(value: number): number {
	return Math.round(value * 10_000) / 10_000;
}

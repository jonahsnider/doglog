// The robots in an extension's frame, which Studio reads. They're asked for when a widget that draws robots first shows,
// and their models when it draws one.
import { RobotConfigError } from '@/three/robot-config';
import { mirrorRobotProjects, type RobotProject, setMirroredProjects } from '@/three/robot-projects';
import { robotPartsStore } from '@/three/robot-parts-store';
import { describedConfig, modelLabel } from '@/extensions/robot-info';
import type { RobotSource } from '../../../../../packages/extension-sdk/src/renderer';
import type { RobotInfo } from '../../../../../packages/extension-sdk/src/robots';

/** A project whose config and models come from Studio */
export function projectFor(robot: RobotInfo, { loadModel }: RobotSource): RobotProject {
	const { name, error } = robot;
	return {
		name,
		mirrored: {
			readConfig: () =>
				error === undefined ? Promise.resolve(describedConfig(robot)) : Promise.reject(new RobotConfigError(error)),
			readFile: async (file) => {
				const part = robot.parts.find((each) => modelLabel(name, each.name) === file);
				return (await loadModel(name, part?.name)).data;
			},
		},
	};
}

export function mirrorRobots(source: RobotSource) {
	let stop: (() => void) | undefined;
	/** Unchanged robots keep their projects, so their models aren't loaded again */
	let projects = new Map<number, RobotProject>();

	function show(): void {
		const robots = source.get();
		if (!robots) {
			return;
		}
		projects = new Map(
			robots.map((robot) => [robot.revision, projects.get(robot.revision) ?? projectFor(robot, source)]),
		);
		robotPartsStore.set(
			Object.fromEntries(
				robots.map(({ name, parts }) => [
					name,
					parts.map(({ name: part, entry, motion }) => ({ name: part, entry, axis: motion.axis })),
				]),
			),
		);
		setMirroredProjects([...projects.values()], robots.find(({ isDefault }) => isDefault)?.name);
	}
	mirrorRobotProjects(() => {
		if (!stop) {
			stop = source.subscribe(show);
			show();
		}
	});
	return {
		dispose(): void {
			stop?.();
			mirrorRobotProjects(undefined);
			setMirroredProjects(undefined);
			robotPartsStore.set({});
		},
	};
}

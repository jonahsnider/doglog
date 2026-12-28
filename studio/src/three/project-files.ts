// Which robots and files a robot project has, kept free of Three.js so it isn't loaded before a robot is drawn
import type { RobotConfig } from '@/three/robot-config';
import type { ProjectFolder, RobotProject } from '@/three/robot-projects';

/** The models a project's robots use, by their paths in the project */
export function modelPaths(robots: readonly RobotConfig[]): Set<string> {
	return new Set(
		robots.flatMap(({ body, parts }) =>
			[...(body ? [body.file] : []), ...parts.flatMap(({ source }) => ('file' in source ? [source.file] : []))].map(
				(path) => path.replaceAll('\\', '/'),
			),
		),
	);
}

/**
 * The saved projects with a folder's robots replaced by the ones named in its config now. Names other projects have are
 * skipped, and a folder that isn't saved anymore isn't added again.
 */
export function withFolderRobots(
	saved: readonly RobotProject[],
	folder: ProjectFolder,
	names: readonly string[],
): readonly RobotProject[] {
	const [{ path, handle }] = folder;
	const known = new Set(folder.map(({ name }) => name));
	// Handles can only be compared asynchronously, and names are unique
	const inFolder = (project: RobotProject) =>
		known.has(project.name) && project.path === path && project.handle?.name === handle?.name && !project.copy;
	const index = saved.findIndex((project) => inFolder(project));
	const others = saved.filter((project) => !inFolder(project));
	const taken = new Set(others.map(({ name }) => name));
	const robots = names
		.filter((name) => !taken.has(name))
		.map((name) => (handle ? { name, handle } : { name, path: path! }));
	return index === -1 ? saved : [...others.slice(0, index), ...robots, ...others.slice(index)];
}

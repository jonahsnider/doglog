// Robot project commands in Studio: the team's Cloud projects and the ones added on this device, see the
// cloud-robot-projects spec. They work like Settings' robot projects list, so end-to-end encryption doesn't matter here.
import { AgentError } from '@doglog/dashboards/agent/agent-error';
import type { Handlers } from '@doglog/dashboards/agent/commands';
import { type CloudProject, latestCloudProject, setCloudProjects } from '@/three/cloud-robots';
import { modelPaths } from '@/three/project-files';
import {
	addProjectFolder,
	folderName,
	getRobotProjectFolders,
	listModelFiles,
	type ProjectFolder,
	projectFileReader,
	refreshRobotConfigs,
	reloadProjectFolder,
	removeRobotProject,
} from '@/three/robot-projects';
import { api } from '../../../cloud/convex/_generated/api.js';

/** Cloud's client, loaded once a Cloud command runs */
const cloudClient = async () => (await import('@/cloud/deployment')).cloudClient;

type RobotHandlers = Pick<Handlers, 'robot_list' | 'robot_get' | 'robot_create' | 'robot_update' | 'robot_delete'>;

/**
 * A Cloud project's ID, or `device:` and its folder's path for one added on this device, which stays the same when its
 * robots are renamed. Projects without a path, on the web, use their first robot's name, which is unique.
 */
function projectIdOf([first]: ProjectFolder): string {
	return first.cloud === undefined ? `device:${first.path ?? first.name}` : first.cloud.projectId;
}

async function loadFolders(): Promise<readonly ProjectFolder[]> {
	await refreshRobotConfigs();
	return getRobotProjectFolders();
}

async function findFolder(projectId: string): Promise<ProjectFolder> {
	const folder = (await loadFolders()).find((other) => projectIdOf(other) === projectId);
	if (folder === undefined) {
		throw new AgentError(`There's no robot project \`${projectId}\`, see \`robot_list\`.`);
	}
	return folder;
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** What keeps a config from drawing its robots: it isn't valid, or its robots use models `models` doesn't have */
async function configProblems(config: string, file: string, models: readonly string[]): Promise<string[]> {
	const { readRobotConfigs } = await import('@/three/robot-config');
	try {
		const robots = await readRobotConfigs((path) =>
			Promise.resolve(path === file ? new TextEncoder().encode(config).buffer : undefined),
		);
		const have = new Set(models);
		return [...modelPaths(robots)]
			.filter((path) => !have.has(path))
			.map((path) => `${path} isn't in the project's folder`);
	} catch (error) {
		return [errorMessage(error)];
	}
}

async function describeCloud(project: CloudProject) {
	const { projectId, robots, folder, file, config, models } = latestCloudProject(project);
	const problems = await configProblems(
		config,
		file,
		models.map(({ path }) => path),
	);
	return {
		projectId,
		cloud: true,
		robots: [...robots],
		folder,
		file,
		config,
		models: models.map(({ path, size }) => ({ path, size })),
		...(problems.length > 0 && { problems }),
	};
}

/** A project added on this device, read from its folder again */
async function describeDevice(folder: ProjectFolder, reload: boolean) {
	const [first] = folder;
	let problems: string[] = [];
	if (reload) {
		try {
			await reloadProjectFolder(first);
		} catch (error) {
			problems.push(errorMessage(error));
		}
	}
	const [{ readConfigFile }, models] = await Promise.all([
		import('@/cloud/cloud-robot-projects'),
		listModelFiles(first),
	]);
	const config = await readConfigFile(projectFileReader(first)).catch(() => undefined);
	if (config !== undefined && problems.length === 0) {
		problems = await configProblems(config.text, config.file, models);
	}
	const robots = getRobotProjectFolders().find((other) => projectIdOf(other) === projectIdOf(folder)) ?? folder;
	return {
		projectId: projectIdOf(folder),
		cloud: false,
		robots: robots.map(({ name }) => name),
		folder: first.path ?? folderName(first),
		...(config && { file: config.file, config: config.text }),
		models: models.map((path) => ({ path })),
		...(problems.length > 0 && { problems }),
	};
}

export const robotHandlers: RobotHandlers = {
	robot_list: async () => ({
		projects: (await loadFolders()).map((folder) => ({
			projectId: projectIdOf(folder),
			cloud: folder[0].cloud !== undefined,
			robots: folder.map(({ name }) => name),
			folder: folder[0].path ?? folderName(folder[0]),
		})),
	}),

	robot_get: async ({ projectId }) => {
		const folder = await findFolder(projectId);
		return folder[0].cloud === undefined ? describeDevice(folder, true) : describeCloud(folder[0].cloud);
	},

	robot_create: async ({ path }) => {
		let names: string[] | undefined;
		try {
			names = await addProjectFolder({ path });
		} catch (error) {
			throw new AgentError(`Couldn't add ${path}: ${errorMessage(error)}`);
		}
		if (names === undefined) {
			throw new AgentError(
				"The folder doesn't have a doglog.jsonc, so Studio offered the user to create one from its AdvantageScope robots. Or write one yourself, then add the folder again.",
			);
		}
		return describeDevice(await findFolder(`device:${path}`), false);
	},

	robot_update: async ({ projectId, config, shared }) => {
		const folder = await findFolder(projectId);
		const [first] = folder;
		if (first.cloud === undefined) {
			if (config !== undefined) {
				throw new AgentError(
					`Edit the project's config file in ${first.path ?? folderName(first)}, then read it again with \`robot_get\`.`,
				);
			}
			if (shared !== true) {
				return describeDevice(folder, false);
			}
			const { shareRobotProject } = await import('@/cloud/cloud-robot-projects');
			let warning: string | undefined;
			try {
				warning = await shareRobotProject(first);
			} catch (error) {
				throw new AgentError(`Couldn't share the project: ${errorMessage(error)}`);
			}
			return {
				...(await describeDevice(folder, false)),
				...(warning !== undefined && { warning: `It was shared without its models: ${warning}.` }),
			};
		}
		if (shared === true) {
			throw new AgentError("It's already one of the team's Cloud projects.");
		}
		if (config !== undefined) {
			const project = latestCloudProject(first.cloud);
			const problems = await configProblems(
				config,
				project.file,
				project.models.map(({ path }) => path),
			);
			if (problems.length > 0) {
				throw new AgentError(`The config wasn't saved: ${problems.join('. ')}.`);
			}
			const { saveCloudConfig } = await import('@/cloud/cloud-robot-projects');
			try {
				await saveCloudConfig(project, config);
			} catch (error) {
				throw new AgentError(`Couldn't save the config: ${errorMessage(error)}`);
			}
		}
		return describeCloud(first.cloud);
	},

	// Neither removes files, unlike removing a Cloud project from Settings, which also removes its folder from storage
	robot_delete: async ({ projectId }) => {
		const [first] = await findFolder(projectId);
		if (first.cloud === undefined) {
			await removeRobotProject(first.name);
			return;
		}
		const { live } = await import('@/cloud/cloud-robot-projects');
		const { session } = live('remove Cloud robot projects');
		await (await cloudClient()).mutation(api.robotProjects.remove, { projectId: first.cloud.projectId });
		const { teamProjects } = await import('@/cloud/cloud-robot-sync');
		setCloudProjects(
			session.teamId,
			teamProjects(session.teamId).filter((other) => other.projectId !== projectId),
		);
	},
};

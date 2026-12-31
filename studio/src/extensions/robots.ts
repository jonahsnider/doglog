// Sends extensions the robots from projects on this device and in Cloud, see the extensions spec's use configured robots.
// They only learn what a config says about a robot, and can only read the models it uses, never where files are.
import * as z from 'zod';
import { cantReachModels } from '@/three/cloud-robots';
import {
	getLastRobot,
	loadedRobotProjects,
	ProjectAccessError,
	projectFileReader,
	readRobotConfig,
	type RobotProject,
	subscribeRobotProjects,
	watchRobotProjects,
} from '@/three/robot-projects';
import { defaultRobotDimensions } from '@doglog/dashboards/three/project-schema';
import type { RobotInfo, RobotModel, RobotModelRequest } from '../../../packages/extension-sdk/src/robots';

const requestSchema = z.object({
	robot: z.string(),
	part: z.string().optional(),
}) satisfies z.ZodType<RobotModelRequest>;

/** An error whose message is for the extension. Others can name files and servers. */
class RobotError extends Error {}

function describeError(error: unknown, name: string, fallback: string): string {
	if (error instanceof RobotError) {
		return error.message;
	}
	return error instanceof ProjectAccessError
		? `Studio needs access to ${name}'s folder. Show the robot in a robot widget to allow it.`
		: fallback;
}

type Described = Omit<RobotInfo, 'isDefault'>;
let revisions = 0;
/** A project whose config or models changed is a new object, see `refreshRobotConfigs()` */
const described = new WeakMap<RobotProject, Promise<Described>>();

async function describe(project: RobotProject): Promise<Described> {
	const { name } = project;
	const revision = ++revisions;
	try {
		const [config, { describeRobot }] = await Promise.all([readRobotConfig(project), import('./robot-info')]);
		if (config === undefined) {
			throw new RobotError(`${name} isn't in its project's configuration anymore.`);
		}
		return { name, revision, ...describeRobot(config) };
	} catch (error) {
		const { describeRobot } = await import('./robot-info');
		const empty = { name, body: undefined, parts: [], devices: {}, dimensions: defaultRobotDimensions };
		const message = `${name}'s configuration can't be read. Check its project in Studio.`;
		return { name, revision, ...describeRobot(empty), error: describeError(error, name, message) };
	}
}

function describeOnce(project: RobotProject): Promise<Described> {
	let promise = described.get(project);
	if (!promise) {
		promise = describe(project);
		described.set(project, promise);
	}
	return promise;
}

/** Send every robot, and again when they change. Returns a function that stops. */
export function sendRobots(send: (robots: readonly RobotInfo[]) => void): () => void {
	let latest = 0;
	let sent: string | undefined;
	async function update(): Promise<void> {
		const turn = ++latest;
		const projects = await loadedRobotProjects();
		const robots = await Promise.all(projects.map((project) => describeOnce(project)));
		// Another change, or stopping, came first
		if (turn !== latest) {
			return;
		}
		const last = getLastRobot();
		// oxlint-disable-next-line oxc/no-map-spread -- Descriptions are kept for the next change
		const next = robots.map((robot): RobotInfo => ({ ...robot, isDefault: robot.name === last }));
		const key = JSON.stringify(next.map(({ revision, isDefault }) => [revision, isDefault]));
		if (key !== sent) {
			sent = key;
			send(next);
		}
	}
	const updateSafely = () => void update().catch(() => {});
	watchRobotProjects();
	const unsubscribe = subscribeRobotProjects(updateSafely);
	updateSafely();
	return () => {
		latest++;
		unsubscribe();
	};
}

async function readModel({ robot, part }: RobotModelRequest): Promise<RobotModel> {
	const project = (await loadedRobotProjects()).find(({ name }) => name === robot);
	if (project === undefined) {
		throw new RobotError(`${robot} isn't added on this device.`);
	}
	const owner = part === undefined ? robot : `${robot}'s part ${part}`;
	try {
		const [config, { claimNodes, glbNodes }] = await Promise.all([
			readRobotConfig(project),
			import('@/three/model-nodes'),
		]);
		const source = part === undefined ? config?.body : config?.parts.find(({ name }) => name === part)?.source;
		if (source === undefined || !('file' in source)) {
			throw new RobotError(`${owner} doesn't have its own model.`);
		}
		const data = await projectFileReader(project)(source.file);
		// The config can name any file in its folder
		const nodes = data && glbNodes(data);
		if (data === undefined || nodes === undefined) {
			throw new RobotError(`${owner}'s model is missing or isn't a binary glTF file.`);
		}
		const parts = part === undefined ? config!.parts : [];
		const claims = parts.map(({ name, source: from }) => ('nodes' in from ? { name, ...from } : { name }));
		const { moves } = claimNodes(nodes, claims, '');
		return {
			data,
			nodes: moves.map((move) => ({
				index: move.node.index,
				part: move.part === undefined ? undefined : parts[move.part]!.name,
			})),
		};
	} catch (error) {
		const unreachable = project.cloud && cantReachModels();
		throw new RobotError(describeError(error, robot, unreachable ?? `${owner}'s model couldn't be loaded.`), {
			cause: error,
		});
	}
}

/** Answer an extension's request for a model */
export async function replyRobotModel(request: unknown, reply: unknown): Promise<void> {
	if (!(reply instanceof MessagePort)) {
		return;
	}
	const send = (message: { opening: true } | { model: RobotModel } | { error: string }) =>
		reply.postMessage(message, []);
	// A model from Cloud can take a while to download
	send({ opening: true });
	try {
		// Copied instead of transferred, since Studio can still be using the bytes
		send({ model: await readModel(requestSchema.parse(request)) });
	} catch (error) {
		send({ error: error instanceof RobotError ? error.message : "The robot's model couldn't be loaded." });
	}
	reply.close();
}

// oxlint-disable landmines/no-test-doubles -- Node has no IndexedDB, which keeps the added projects
import { BoxGeometry, Group, Matrix4, Mesh, type Object3D, Scene } from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeEach, expect, test, vi } from 'vite-plus/test';
import { cloudProject, cloudProjectsStore, sha256 } from '@/three/cloud-robots';
import { placeRobotParts, readRobotConfigs, type RobotConfig } from '@/three/robot-config';
import { refreshRobotConfigs, rememberRobot } from '@/three/robot-projects';
import type { RobotInfo, RobotModel, RobotModelRequest } from '../../../packages/extension-sdk/src/robots';
// oxlint-disable-next-line import/no-unassigned-import -- Loads it before the tests' time limits start
import '@/three/model-nodes';
import { projectFor } from './renderer/app/robots';
import { describedConfig, describeRobot, modelLabel } from './robot-info';
import { replyRobotModel, sendRobots } from './robots';

const stored = vi.hoisted(() => new Map<string, unknown>());
vi.mock('idb-keyval', () => ({
	createStore: () => undefined,
	get: (key: string) => Promise.resolve(stored.get(key)),
	set: (key: string, value: unknown) => Promise.resolve(void stored.set(key, value)),
	keys: () => Promise.resolve([]),
	del: () => Promise.resolve(),
	clear: () => Promise.resolve(),
}));

const encode = (text: string) => new TextEncoder().encode(text).buffer;
const config = {
	robots: [
		{
			name: 'Comp',
			model: 'secret/robot',
			mount: { z: 0.1, yaw: 90 },
			dimensions: { length: 0.8, width: 0.7 },
			parts: {
				Arm: {
					nodes: [{ name: 'Robot', nodes: [{ name: 'Arm' }] }],
					exclude: [{ name: 'Robot', nodes: [{ name: 'Arm', nodes: [{ name: 'Cover' }] }] }],
					entry: '/Arm/Angle',
					axis: 'pitch',
					origin: { x: 0.2, z: 0.5 },
					rest: 10,
					unit: 'degrees',
				},
				Wrist: { model: 'secret/notes.txt', parent: 'Arm', origin: { x: 0.6, z: 0.5, roll: 45 } },
			},
		},
	],
};

const configFile = () => encode(JSON.stringify(config));

function named(name: string, ...children: Group[]) {
	const group = new Group();
	group.name = name;
	return group.add(new Mesh(new BoxGeometry()), ...children);
}

/** A binary glTF file of a robot with an arm that has a cover */
async function robotGlb(): Promise<ArrayBuffer> {
	const scene = new Scene().add(named('Robot', named('Bumpers'), named('Arm', named('Cover'))));
	const glb = await new GLTFExporter().parseAsync(scene, { binary: true });
	if (!(glb instanceof ArrayBuffer)) {
		throw new TypeError('Expected a binary file');
	}
	return glb;
}

let revision = 0;
async function addProject(file: ArrayBuffer, model: ArrayBuffer) {
	const files = new Map([
		['doglog.json', file],
		['secret/robot', model],
		['secret/notes.txt', encode('private notes that are longer than a glTF header')],
	]);
	const copy = { id: 'copy', revision: String(++revision), folder: 'private-folder', models: new Map(), files };
	stored.set('doglog-studio:robot-projects', [{ name: 'Comp', copy }]);
	await refreshRobotConfigs();
}

beforeEach(() => {
	vi.stubGlobal('window', new EventTarget());
	// The exporter reads its blobs with it
	vi.stubGlobal(
		'FileReader',
		class {
			result: ArrayBuffer | undefined;
			onloadend: (() => void) | undefined;
			async readAsArrayBuffer(blob: Blob) {
				this.result = await blob.arrayBuffer();
				this.onloadend?.();
			}
		},
	);
});

type Reply = { model?: RobotModel; error?: string };
async function load(request: RobotModelRequest): Promise<Reply> {
	const { port1, port2 } = new MessageChannel();
	const reply = await new Promise<Reply>((resolve) => {
		port1.addEventListener('message', ({ data }: MessageEvent<Reply | { opening: true }>) => {
			if (!('opening' in data)) {
				resolve(data);
			}
		});
		port1.start();
		void replyRobotModel(request, port2);
	});
	port1.close();
	return reply;
}

test('extensions get a robot that Studio places the same way, without its paths, and again when it changes', async () => {
	await addProject(configFile(), await robotGlb());
	let stop: (() => void) | undefined;
	const sent = new ReadableStream<readonly RobotInfo[]>({
		start(controller) {
			stop = sendRobots((robots) => controller.enqueue(robots));
		},
	}).getReader();
	const next = async () => (await sent.read()).value![0]!;

	const robot = await next();
	expect(robot).toMatchObject({ name: 'Comp', isDefault: false, hasModel: true, dimensions: { length: 0.8 } });
	expect(JSON.stringify(robot)).not.toMatch(/secret|private|copy/u);

	const files = new Map([['doglog.json', configFile()]]);
	const [original] = await readRobotConfigs((file) => Promise.resolve(files.get(file)));
	const received = describedConfig(structuredClone(robot));
	const poses = [30, new Matrix4().makeTranslation(0.1, 0, 0.2)];
	const place = (parts: RobotConfig['parts']) =>
		placeRobotParts(parts, poses).flatMap((matrix) => matrix.toArray().map((value) => Number(value.toFixed(6)) + 0));
	expect(place(received.parts)).toEqual(place(original!.parts));

	// Returning to Studio without changes sends nothing before the next change
	await refreshRobotConfigs();
	rememberRobot('Comp');
	expect(await next()).toMatchObject({ isDefault: true, revision: robot.revision });

	await addProject(encode(JSON.stringify({ robots: [{ name: 'Comp', model: '../outside' }] })), new ArrayBuffer(0));
	const invalid = await next();
	expect(invalid.revision).not.toBe(robot.revision);
	expect(invalid.error).toBe("Comp's configuration can't be read. Check its project in Studio.");
	stop?.();
});

test('a model comes with the nodes of each part, and leaves the cached file intact', async () => {
	const glb = await robotGlb();
	await addProject(configFile(), glb);
	const { model } = await load({ robot: 'Comp' });
	const { parser } = await new GLTFLoader().parseAsync(model!.data, '');
	const nodes = (await Promise.all(
		model!.nodes.map(({ index }) => parser.getDependency('node', index)),
	)) as readonly Object3D[];
	expect(nodes.map(({ name }, index) => [name, model!.nodes[index]!.part])).toEqual([
		['Arm', 'Arm'],
		['Cover', undefined],
	]);
	expect(model!.data.byteLength).toBe(glb.byteLength);
	expect((await load({ robot: 'Comp' })).model?.data.byteLength).toBe(glb.byteLength);
});

test("a part named like its robot's model loads its own model in an extension's frame", async () => {
	const part = "Comp's model";
	const json = { robots: [{ name: 'Comp', model: 'body.glb', parts: { [part]: { model: 'part.glb' } } }] };
	const files = new Map([['doglog.json', encode(JSON.stringify(json))]]);
	const [original] = await readRobotConfigs((file) => Promise.resolve(files.get(file)));
	const robot = { name: 'Comp', revision: 1, isDefault: true, ...describeRobot(original!) };
	const { mirrored } = projectFor(robot, {
		get: () => [robot],
		subscribe: () => () => {},
		loadModel: (_, name) => Promise.resolve({ data: encode(`Loaded ${name}`), nodes: [] }),
	});
	const { body, parts } = await mirrored!.readConfig();
	const read = async (file: string) => new TextDecoder().decode(await mirrored!.readFile(file));
	expect(await read(body!.file)).toBe('Loaded undefined');
	const file = modelLabel('Comp', part);
	expect(parts[0]!.source).toEqual({ file });
	expect(await read(file)).toBe(`Loaded ${part}`);
});

test('only binary glTF files that the robot uses can be read', async () => {
	await addProject(configFile(), await robotGlb());
	expect(await load({ robot: 'Comp', part: 'Wrist' })).toEqual({
		error: "Comp's part Wrist's model is missing or isn't a binary glTF file.",
	});
	expect(await load({ robot: 'Comp', part: 'Arm' })).toEqual({ error: "Comp's part Arm doesn't have its own model." });
	expect(await load({ robot: 'Comp', part: 'secret/robot' })).toHaveProperty('error');
	expect(await load({ robot: 'secret/robot' })).toEqual({ error: "secret/robot isn't added on this device." });
});

test('a local robot overrides a cached Cloud robot with the same name until removed', async () => {
	const glb = await robotGlb();
	const hash = await sha256(glb);
	const project = cloudProject('shared', 1, {
		folder: 'team',
		file: 'doglog.json',
		config: JSON.stringify(config),
		models: [{ path: 'secret/robot', size: glb.byteLength, sha256: hash }],
	});
	stored.set(hash, glb);
	cloudProjectsStore.set({ teamId: 'team', projects: [project] });
	try {
		await addProject(encode(JSON.stringify({ robots: [{ name: 'Comp' }] })), new ArrayBuffer(0));
		expect(await load({ robot: 'Comp' })).toHaveProperty('error');
		stored.delete('doglog-studio:robot-projects');
		await refreshRobotConfigs();
		expect((await load({ robot: 'Comp' })).model?.data).toEqual(glb);
	} finally {
		cloudProjectsStore.set(undefined);
		stored.delete(hash);
		await refreshRobotConfigs();
	}
});

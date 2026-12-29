// oxlint-disable landmines/no-test-doubles -- Node has no IndexedDB. Both native windows share this one.
import { beforeEach, expect, test, vi } from 'vite-plus/test';

const stored = vi.hoisted(() => new Map<string, Map<string, unknown>>());
const store = (name = 'default') => {
	const values = stored.get(name) ?? new Map<string, unknown>();
	stored.set(name, values);
	return values;
};
vi.mock('idb-keyval', () => {
	return {
		createStore: (name: string) => name,
		get: (key: string, name?: string) => Promise.resolve(store(name).get(key)),
		set: (key: string, value: unknown, name?: string) => Promise.resolve(void store(name).set(key, value)),
		del: (key: string, name?: string) => Promise.resolve(void store(name).delete(key)),
		clear: (name?: string) => {
			store(name).clear();
			return Promise.resolve();
		},
		keys: (name?: string) => Promise.resolve([...store(name).keys()]),
	};
});

const hash = 'a'.repeat(64);
const model = new Uint8Array([1, 2, 3]).buffer;
const data = {
	folder: 'robot-2026',
	file: 'doglog.jsonc' as const,
	config: '{ "robots": [{ "name": "581 2026", "model": "cad/robot.glb" }] }',
	models: [{ path: 'cad/robot.glb', size: 3, sha256: hash }],
};

/** Studio's modules as one of the native app's windows loads them */
async function openWindow(url: string) {
	vi.resetModules();
	vi.stubGlobal('location', new URL(url));
	vi.stubGlobal('window', new EventTarget());
	const [robots, bridge, projects, storage] = await Promise.all([
		import('@/three/cloud-robots'),
		import('./ios-robot-projects'),
		import('@/three/robot-projects'),
		import('@/storage/team-storage'),
	]);
	return { ...robots, ...bridge, ...projects, ...storage };
}

async function openWindows() {
	vi.stubEnv('VITE_DOGLOG_IOS_RENDERER', '1');
	const cloud = await openWindow('http://localhost/?cloud');
	const viewer = await openWindow('http://localhost/embed');
	/** What the native app does with each state from the Cloud window */
	const send = async (team: string | undefined) => {
		viewer.showCloudRobots(cloud.cloudRobots(team));
		await viewer.refreshRobotConfigs();
		return viewer.getRobotProjects();
	};
	return { cloud, viewer, send };
}

// The three cases each need their own module state, like separate windows.
const offline = await openWindows();
const downloading = await openWindows();
vi.stubEnv('VITE_DOGLOG_IOS_RENDERER', '');
const embed = await openWindow('http://localhost/embed');

beforeEach(() => stored.clear());

test('native widgets draw saved Cloud robots offline until the team changes or the user signs out', async () => {
	stored.set('doglog-cloud-robot-models', new Map([[hash, model]]));
	const { cloud, viewer, send } = offline;
	cloud.setCloudProjects('a', [cloud.cloudProject('project', 1, data)]);
	await vi.waitFor(() => expect(cloud.cachedModelsStore.get()).toEqual(new Set([hash])));

	const [robot] = await send('a');
	expect(robot).toMatchObject({ name: '581 2026', cloud: { projectId: 'project' } });
	const read = viewer.projectFileReader(robot!);
	expect(new TextDecoder().decode(await read('doglog.jsonc'))).toBe(data.config);
	expect(await read('cad/robot.glb')).toEqual(model);
	// Its loaded models are kept while other projects change
	cloud.putCloudProject('a', cloud.cloudProject('other', 1, { ...data, folder: 'other', config: '{}' }));
	expect((await send('a'))[0]).toBe(robot);

	// The session changes teams before the projects do
	expect(await send('b')).toEqual([]);
	expect(await send('a')).toHaveLength(1);
	cloud.clearCloudProjects();
	expect(await send('a')).toEqual([]);
	expect(await send(undefined)).toEqual([]);
	expect(viewer.cloudProjectsStore.get()).toBeUndefined();
});

test('native widgets say why a model is missing and load its robot again once it downloads', async () => {
	const { cloud, viewer, send } = downloading;
	cloud.setCloudProjects('a', [cloud.cloudProject('project', 1, data)]);
	await vi.waitFor(() => expect(cloud.cachedModelsStore.get()).toEqual(new Set()));
	const read = async () => viewer.projectFileReader((await send('a'))[0]!)('cad/robot.glb');
	await expect(read()).rejects.toThrow("Cloud robots' models need your team's storage");

	const secret = 'storage-secret';
	cloud.teamStorageStore.set({
		teamId: 'a',
		connection: { kind: 'sftp', host: 'nas.example', port: 22, username: 'team', password: secret, root: 'logs' },
	});
	await expect(read()).rejects.toThrow('needs the desktop app');
	expect(cloud.cloudRobots('a')).not.toContain(secret);
	expect(viewer.teamStorageStore.get()).toBeNull();

	const [waiting] = await send('a');
	await cloud.cacheModel(hash, model);
	const [downloaded] = await send('a');
	expect(downloaded).not.toBe(waiting);
	expect(await read()).toEqual(model);
});

test('public embeds ignore Cloud robots saved on the device', async () => {
	stored.set(
		'doglog-cloud-robot-projects',
		new Map([['projects', { teamId: 'a', projects: [{ ...data, projectId: 'project', robots: ['581 2026'] }] }]]),
	);

	await embed.refreshRobotConfigs();
	expect(embed.getRobotProjects()).toEqual([]);
});

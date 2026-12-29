// oxlint-disable landmines/no-test-doubles -- Node has no web view, script message handler, IndexedDB, or Cloud connection.
import { expect, test, vi } from 'vite-plus/test';
import type { Id } from '../../../cloud/convex/_generated/dataModel';

const cloud = vi.hoisted(() => ({ mine: undefined as unknown, update: () => {} }));
const device = vi.hoisted(() => {
	const read = { saved: Promise.resolve<unknown>(undefined), finish: (_saved: unknown) => {} };
	read.saved = new Promise((resolve) => {
		read.finish = resolve;
	});
	return read;
});
vi.stubEnv('VITE_CONVEX_URL', 'https://example.invalid');
vi.stubGlobal('location', new URL('studio://localhost/embed/index.html?cloud'));
vi.mock('idb-keyval', () => ({
	createStore: () => {},
	get: () => device.saved,
	set: () => Promise.resolve(),
	clear: () => Promise.resolve(),
	keys: () => Promise.resolve([]),
}));
vi.mock('@/cloud/deployment', async (original) => ({
	...(await original<object>()),
	cloudClient: {
		watchQuery: () => ({
			localQueryResult: () => cloud.mine,
			onUpdate(listener: () => void) {
				cloud.update = listener;
				return () => {};
			},
		}),
	},
}));
const { cloudAccountStore, cloudSessionStore, teamDefaultsStore } = await import('@/cloud/session');
const { clearCloudProjects, cloudProject, cloudProjectsStore } = await import('@/three/cloud-robots');
const { startCloudBridge } = await import('./ios-cloud');

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Opaque database IDs in a local fixture
const id = <Table extends 'users' | 'teams' | 'memberships'>(value: string) => value as Id<Table>;
const project = (name: string, ...robots: string[]) =>
	cloudProject(`${name}-id`, 1, {
		folder: name,
		file: 'doglog.jsonc',
		config: `{ // Private\n"robots": ${JSON.stringify(robots.map((robot) => ({ name: robot })))} }`,
		models: [{ path: 'cad/private.glb', size: 1, sha256: 'a'.repeat(64) }],
	});
const joined = (team: string) => ({
	id: team,
	membershipId: `${team}-member`,
	name: team,
	defaults: { teamNumber: null },
});
const session = (team: string) => ({
	userId: id<'users'>('user'),
	teamId: id<'teams'>(team),
	membershipId: id<'memberships'>(`${team}-member`),
});
const account = (user: string) => ({ id: id<'users'>(user), displayName: null });
/** What Cloud says the account's team is, `null` for none and `undefined` before it answers */
function answer(mine: ReturnType<typeof joined> | null | undefined) {
	cloud.mine = mine;
	cloud.update();
}

test('native Settings lists only the current team’s Cloud robot projects', async () => {
	const states: { robotProjects: unknown[]; cloudRobots: string | null; teamNumber?: number }[] = [];
	const shown = () => states.at(-1)!.robotProjects;
	vi.stubGlobal('window', new EventTarget());
	const handler = { postMessage: (state: (typeof states)[number]) => states.push(state) };
	vi.stubGlobal('webkit', { messageHandlers: { cloudState: handler, relay: { postMessage: () => {} } } });
	const a = [{ id: 'robot-2026-id', name: 'robot-2026', robots: ['581 2026', 'Practice'] }];
	const b = [{ id: 'other-id', name: 'other', robots: ['254 2026'] }];

	startCloudBridge(() => Promise.reject(new Error('Unexpected link')));
	// Signed out
	expect(shown()).toEqual([]);

	// Offline, with the projects read from the device after the session
	teamDefaultsStore.set({ teamId: session('a').teamId, teamNumber: 581 });
	cloudSessionStore.set(session('a'));
	expect(states.at(-1)?.teamNumber).toBeUndefined();
	cloudAccountStore.set(account('user'));
	expect(shown()).toEqual([]);
	expect(states.at(-1)?.teamNumber).toBe(581);
	device.finish({ teamId: 'a', projects: [project('robot-2026', '581 2026', 'Practice'), project('empty')] });
	await vi.waitFor(() => expect(shown()).toEqual(a));
	// Its widgets get them once the models on the device are known
	await vi.waitFor(() => expect(states.at(-1)?.cloudRobots).toContain('581 2026'));
	answer(joined('a'));
	expect(states.at(-1)?.teamNumber).toBeUndefined();
	expect(shown()).toEqual(a);

	// Cloud switches teams before the saved session, and the session before the projects
	answer(joined('b'));
	expect(shown()).toEqual([]);
	expect(states.at(-1)?.cloudRobots).toBeNull();
	cloudSessionStore.set(session('b'));
	answer(undefined);
	expect(states.at(-1)?.teamNumber).toBeUndefined();
	answer(joined('b'));
	expect(shown()).toEqual([]);
	cloudProjectsStore.set({ teamId: 'b', projects: [project('other', '254 2026')] });
	expect(shown()).toEqual(b);

	cloudAccountStore.set(account('someone else'));
	expect(shown()).toEqual([]);
	cloudAccountStore.set(account('user'));
	expect(shown()).toEqual(b);
	// Removed from the team
	answer(null);
	expect(shown()).toEqual([]);
	answer(joined('b'));
	expect(shown()).toEqual(b);
	cloudAccountStore.set(null);
	expect(shown()).toEqual([]);
	expect(states.at(-1)?.cloudRobots).toBeNull();
	clearCloudProjects();
});

test('projects cleared while they’re read from the device stay forgotten', async () => {
	vi.resetModules();
	const fresh = await import('@/three/cloud-robots');
	const loading = fresh.loadCloudProjects();
	fresh.clearCloudProjects();
	await loading;
	expect(await device.saved).toMatchObject({ teamId: 'a' });
	expect(fresh.cloudProjectsStore.get()).toBeUndefined();
});

import { createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import type * as idb from 'idb-keyval';
import { setDashboardLocked } from '@doglog/dashboards/dashboards/doc';
import * as z from 'zod';
import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeAll, expect, test, vi } from 'vite-plus/test';
import { createDashboard, deleteDashboard, getDoc } from '@/dashboards/dashboards';
import { describeDashboard } from '@/dashboards/operations';
import { createDataSet } from '@/data/data-store';
import { sourceState, updateSources } from '@/data/source-store';
import { setAppRouter } from '@/lib/app-router';
import type { ResourceRef } from '../../../packages/extension-sdk/src/resources';
import { replyCommands, requestCommands } from './command-requests';
import { listExtensionCommands } from './commands';
import { installExtension } from './manager';

// oxlint-disable landmines/no-test-doubles -- No page, IndexedDB or animation frames in the Node test environment.
vi.hoisted(() => {
	vi.stubGlobal('location', { origin: 'https://studio.test', pathname: '/' });
	vi.stubGlobal('requestAnimationFrame', () => 0);
});
vi.mock('idb-keyval', async (importOriginal) => ({
	...(await importOriginal<typeof idb>()),
	set: () => Promise.resolve(),
}));
// oxlint-enable landmines/no-test-doubles

await Promise.all([
	import('./parser-sandbox'),
	import('./bridge'),
	import('./dashboard'),
	import('./open-page'),
	import('./resource-links'),
]);

function install(id: string, commands: { id: string; [key: string]: unknown }[]) {
	const manifest = {
		id,
		name: id,
		version: '1.0.0',
		studioVersion: '2026.7.0',
		commands: commands.map((command) => ({ name: command.id, entrypoint: 'run.js', contexts: [], ...command })),
	};
	return installExtension(
		zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)), 'run.js': strToU8('export default {}') }),
	);
}

const entry = (name: string): ResourceRef => ({
	type: 'entry',
	source: { type: 'source', kind: 'session', id: 'log' },
	name,
});
const speed = entry('/Speed');
const raw = entry('/Raw');

beforeAll(async () => {
	await install('caller', [{ id: 'mine', intents: [{ intent: 'export', resource: 'entry', name: '/Mine' }] }]);
	await install('viewer', [
		{ id: 'raw', public: true, intents: [{ intent: 'visualize', resource: 'entry', types: ['raw', 'double'] }] },
		{
			id: 'hidden',
			mcp: true,
			variations: [{ id: 'private', name: 'Private' }],
			intents: [{ intent: 'visualize', resource: 'entry' }],
		},
		{
			id: 'compare',
			public: true,
			variations: [{ id: 'left', name: 'Left' }],
			intents: [{ intent: 'viewer/compare', resource: 'entry' }],
		},
	]);
	await install('other', [
		{ id: 'raw', public: true, intents: [{ intent: 'visualize', resource: 'entry', types: ['raw'], name: '/Ra*' }] },
	]);
});

async function show(dashboardId?: string) {
	const rootRoute = createRootRoute();
	const router = createRouter({
		routeTree: rootRoute.addChildren([
			createRoute({ getParentRoute: () => rootRoute, path: '/' }),
			createRoute({ getParentRoute: () => rootRoute, path: '/dashboards/$dashboardId' }),
		]),
		history: createMemoryHistory({ initialEntries: [dashboardId === undefined ? '/' : `/dashboards/${dashboardId}`] }),
	});
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Has the routes these commands use
	setAppRouter(router as unknown as Parameters<typeof setAppRouter>[0]);
	await router.load();
	const data = createDataSet();
	data.addEntry('/Speed', 'double');
	data.addEntry('/Raw', 'raw');
	data.publish();
	sourceState.logData.set('log', data);
	updateSources({ logs: [{ type: 'log', id: 'log', fileName: 'Q12.wpilog', status: 'loaded' }] });
}

afterEach(() => {
	updateSources({ logs: [] });
	sourceState.logData.clear();
});

const request = (input: object, extension = 'caller', owner?: string) =>
	// Requests that fail before they run anything throw right away
	new Promise((resolve) => {
		resolve(requestCommands(input, { extensionId: extension, dashboardId: owner }));
	});
const commandsSchema = z.array(z.object({ id: z.string() }));
const ids = async (input: object, extension?: string) =>
	commandsSchema.parse(await request(input, extension)).map(({ id }) => id);
const match = (intent: string, resource: ResourceRef) => ids({ action: 'match', intent, resource });

test('extensions only find and run their own commands and public ones, apart from MCP', async () => {
	await show();
	expect((await ids({ action: 'list' })).toSorted()).toEqual([
		'caller/mine',
		'other/raw',
		'studio.export',
		'studio.open',
		'studio.visualize',
		'viewer/compare',
		'viewer/raw',
	]);
	expect(await ids({ action: 'list' }, 'viewer')).toContain('viewer/hidden');
	expect(listExtensionCommands().map(({ id }) => id)).toEqual(['viewer/hidden']);
	await expect(request({ action: 'run', id: 'viewer/hidden' })).rejects.toThrow('unavailable');
	// Studio's other commands can act on the robot
	await expect(request({ action: 'run', id: 'enableRobot' })).rejects.toThrow('unavailable');
});

test('Studio handles an intent before extensions, and several extensions are ambiguous', async () => {
	await show();
	expect(await match('visualize', speed)).toEqual(['studio.visualize', 'viewer/raw']);
	expect(await match('visualize', raw)).toEqual(['viewer/raw', 'other/raw']);
	expect(await match('viewer/compare', raw)).toEqual(['viewer/compare']);
	expect(await match('export', speed)).toEqual([]);

	const { port1, port2 } = new MessageChannel();
	const reply = new Promise((resolve) => {
		port1.addEventListener('message', ({ data }) => resolve(data), { once: true });
	});
	port1.start();
	await replyCommands({ action: 'intent', intent: 'visualize', resource: raw }, port2, {
		extensionId: 'caller',
	});
	expect(await reply).toEqual({
		error: 'Several commands can handle "visualize": viewer/raw, other/raw. Pass one as the command option.',
		commands: [
			{ id: 'viewer/raw', name: 'raw' },
			{ id: 'other/raw', name: 'raw' },
		],
	});
	port1.close();
});

test('visualizing adds to the shown dashboard, in a chosen widget, and rejects when it cannot', async ({
	onTestFinished,
}) => {
	const { id } = createDashboard();
	onTestFinished(() => {
		deleteDashboard(id);
		// oxlint-disable-next-line landmines/no-test-doubles -- Later tests' router would take itself for a browser.
		vi.stubGlobal('document', undefined);
	});
	await show();
	const visualize = { action: 'intent', intent: 'visualize', resource: speed };
	await expect(request(visualize)).rejects.toThrow('Open a dashboard first.');
	await show(id);
	await expect(request(visualize, 'caller', 'prerendered')).rejects.toThrow('no longer visible');
	await expect(request({ ...visualize, widget: 'field' })).rejects.toThrow('"field"');
	await request(visualize);
	expect(describeDashboard(id).layout).toMatchObject({ widget: { type: 'graph', bindings: [{ entry: '/Speed' }] } });

	// oxlint-disable landmines/no-test-doubles -- No panes to measure in the Node test environment.
	vi.stubGlobal('document', { querySelector: () => null });
	vi.stubGlobal('CSS', { escape: String });
	// oxlint-enable landmines/no-test-doubles
	setDashboardLocked(getDoc(id).doc, true);
	const run = { action: 'run', id: 'studio.visualize', args: { resource: speed, widget: 'table' } };
	await expect(request(run)).rejects.toThrow('locked');
	setDashboardLocked(getDoc(id).doc, false);
	await request(run);
	expect(describeDashboard(id).layout).toMatchObject({
		children: [{ widget: { type: 'graph' } }, { widget: { type: 'table', bindings: [{ entry: '/Speed' }] } }],
	});
});

test('only opening can match a resource that is not open yet, if Studio could still find it', async () => {
	await show();
	const recording = { type: 'source', kind: 'recording', id: 'r1-gone' } as const;
	expect(await match('open', { type: 'entry', source: recording, name: '/Speed' })).toEqual(['studio.open']);
	expect(await match('visualize', { type: 'entry', source: recording, name: '/Speed' })).toEqual([]);
	expect(await match('open', { type: 'source', kind: 'session', id: 'closed' })).toEqual([]);
	expect(await match('open', entry('/Missing'))).toEqual([]);
	expect(await match('open', { type: 'page', extension: 'viewer', page: 'missing' })).toEqual([]);
});

test('intent discovery respects visibility and requires a valid choice for the target', async () => {
	await show();
	const intent = { intent: 'viewer/compare', resource: raw };
	expect(await request({ ...intent, action: 'intentVariations' })).toEqual([{ id: 'left', name: 'Left' }]);
	await expect(request({ ...intent, action: 'intent', variationId: 'missing' })).rejects.toThrow('unavailable');
	await expect(request({ action: 'variations', id: 'viewer/hidden' })).rejects.toThrow('unavailable');
});

import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	defaultParseSearch,
} from '@tanstack/react-router';
import { splitPane, panes } from '@doglog/dashboards/panes/layout';
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { cloudSessionStore } from '@/cloud/session';
import { createDashboard, deleteDashboard, getDashboard, updateDashboard } from '@/dashboards/dashboards';
import { zoomPane } from '@/dashboards/pane-state';
import { getFocusedPane, getZoomedPane } from '@/dashboards/panes';
import type { DataSet } from '@/data/data-set';
import { createDataSet } from '@/data/data-store';
import { type LogSource, sourcesStore, sourceState, updateLog, updateSources } from '@/data/source-store';
import { revealEntryStore } from '@/entries/editing';
import { setAppRouter } from '@/lib/app-router';
import { getCursorTime } from '@/timeline/timeline';
import type { ResourceRef, SourceResourceRef } from '../../../packages/extension-sdk/src/resources';
import { openResource, resolveResource, resourceRefSchema, resourceTimeSchema } from './resources';
import { resourceLink, sharedResourceLink } from './resource-links';
import { sourceRef } from './source-refs';

// oxlint-disable landmines/no-test-doubles -- Tests have no page address, which links start with, or animation frames
vi.hoisted(() => {
	vi.stubGlobal('location', { origin: 'https://studio.test', pathname: '/' });
	vi.stubGlobal('requestAnimationFrame', () => 0);
});
// oxlint-enable landmines/no-test-doubles

const micros = 1_000_000;

function startRouter() {
	const rootRoute = createRootRoute();
	const router = createRouter({
		routeTree: rootRoute.addChildren([
			createRoute({ getParentRoute: () => rootRoute, path: '/' }),
			createRoute({ getParentRoute: () => rootRoute, path: '/resource' }),
			createRoute({ getParentRoute: () => rootRoute, path: '/dashboards/$dashboardId' }),
		]),
		history: createMemoryHistory({ initialEntries: ['/'] }),
	});
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Has the routes these resources use
	setAppRouter(router as unknown as Parameters<typeof setAppRouter>[0]);
	return router;
}

function setLiveData(data: DataSet | undefined) {
	// oxlint-disable-next-line landmines/no-imported-mutation -- How connecting sets it, and every test clears it
	sourceState.liveData = data;
}

function openLog(log: Partial<LogSource> & { id: string }) {
	const data = createDataSet();
	data.addEntry('/Speed', 'double').samples.push(110 * micros, 1);
	data.setStartTime(100 * micros);
	data.extendTimeRange(100 * micros, 200 * micros);
	data.publish();
	sourceState.logData.set(log.id, data);
	const opened: LogSource = { type: 'log', fileName: 'Q12.wpilog', status: 'loaded', recordingId: null, ...log };
	updateSources({ logs: [...sourcesStore.get().logs, opened] });
	return opened;
}

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Cloud's IDs are branded strings
const run = {
	id: 'run',
	folder: '',
	start: 0,
	match: undefined,
	kind: 'other',
	event: undefined,
	logs: [{ name: 'Q12.wpilog', size: 1, fileId: 'file' }],
	videos: [],
} as unknown as NonNullable<LogSource['run']>;

let router: ReturnType<typeof startRouter>;
beforeEach(async () => {
	router = startRouter();
	await router.load();
});
afterEach(() => {
	updateSources({ live: undefined, logs: [] });
	sourceState.logData.clear();
	setLiveData(undefined);
	cloudSessionStore.set(null);
});

test('a session reference stops resolving when another live session replaces its own', () => {
	setLiveData(createDataSet());
	updateSources({ live: { type: 'live', host: '10.5.81.2', status: 'connected' } });
	const ref = sourceRef(sourcesStore.get().live!);
	expect(resolveResource(ref)).toBeDefined();
	updateSources({ live: { type: 'live', host: '10.5.81.2', status: 'reconnecting' } });
	expect(resolveResource(ref)).toBeDefined();
	setLiveData(createDataSet());
	expect(resolveResource(ref)).toBeUndefined();
});

test("a log uploaded over a recording in the team's storage is not that recording", () => {
	const ref: SourceResourceRef = {
		type: 'source',
		kind: 'recording',
		id: 'r1-before',
		cloud: { run: 'run', file: 'file' },
	};
	const stored = openLog({ id: 'log', recordingId: 'r1-after', run });
	expect(sourceRef(stored)).toMatchObject({ id: 'r1-after', cloud: ref.cloud });
	expect(resolveResource(ref)).toBeUndefined();
	expect(resolveResource({ ...ref, id: 'r1-after' })).toBeDefined();
});

test('opening an entry shows its hidden source and moves to a time in that recording', async () => {
	openLog({ id: 'other', recordingId: 'r1-other' });
	const log = openLog({ id: 'log', recordingId: 'r1-log', hidden: true });
	const ref: ResourceRef = { type: 'entry', source: sourceRef(log), name: '/Speed' };
	await openResource(ref, { time: 12.5 });
	expect(sourcesStore.get().logs.map(({ hidden }) => hidden === true)).toEqual([false, false]);
	expect(revealEntryStore.get()).toEqual({ name: '/Speed' });
	expect(getCursorTime()).toBe(112.5 * micros);
	await expect(openResource({ ...ref, name: '/Missing' })).rejects.toThrow('/Missing');
});

test('opening a log that is still loading waits until it is identified', async () => {
	openLog({ id: 'log', status: 'loading', recordingId: undefined });
	const opened = openResource({ type: 'source', kind: 'recording', id: 'r1-log' });
	const missing = openResource({ type: 'source', kind: 'recording', id: 'r1-other' });
	updateLog('log', { status: 'loaded', recordingId: 'r1-log' });
	await Promise.all([opened, expect(missing).rejects.toThrow('find')]);
});

test('opening a pane shows its dashboard with the pane focused and visible', async ({ onTestFinished }) => {
	const { id } = createDashboard();
	onTestFinished(() => deleteDashboard(id));
	updateDashboard(id, (dashboard) => ({
		...dashboard,
		layout: splitPane(dashboard.layout, panes(dashboard.layout)[0]!.id, 'row'),
	}));
	const [first, second] = panes(getDashboard(id)!.layout);
	zoomPane(id, first!.id);
	// The router only builds locations in Node, where it takes itself for a server
	const navigate = vi.spyOn(router, 'navigate');
	await openResource({ type: 'pane', dashboardId: id, id: second!.id });
	expect(navigate.mock.calls).toMatchObject([[{ to: '/dashboards/$dashboardId', params: { dashboardId: id } }]]);
	expect(getFocusedPane(getDashboard(id)!).id).toBe(second!.id);
	expect(getZoomedPane(getDashboard(id)!)).toBeUndefined();
	await expect(openResource({ type: 'pane', dashboardId: id, id: 'closed' })).rejects.toThrow('closed');
});

test('links keep the reference and time, and only stored recordings have one to share', () => {
	const loading = openLog({ id: 'log', status: 'loading', recordingId: undefined, run });
	const source = sourceRef(loading);
	const ref: ResourceRef = { type: 'entry', source, name: '/Drive & "Aim"/50%+ $x' };
	expect(() => resourceLink(ref)).toThrow('finished loading');

	updateLog('log', { status: 'loaded', recordingId: 'r1-log' });
	const link = new URL(resourceLink(ref, { time: 1.5 }));
	const search: Record<string, unknown> = defaultParseSearch(link.search);
	const recording: SourceResourceRef = {
		type: 'source',
		kind: 'recording',
		id: 'r1-log',
		name: 'Q12.wpilog',
		cloud: { run: 'run', file: 'file' },
	};
	expect(resourceRefSchema.parse(search['ref'])).toEqual({ ...ref, source: recording });
	expect(resourceTimeSchema.parse(search['time'])).toBe(1.5);

	expect(sharedResourceLink(ref)).toBeUndefined();
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Only the team matters here
	cloudSessionStore.set({ teamId: 'team' } as unknown as Parameters<typeof cloudSessionStore.set>[0]);
	expect(sharedResourceLink(ref)).toContain('/resource?ref=');
	expect(sharedResourceLink({ type: 'source', kind: 'recording', id: 'r1-local' })).toBeUndefined();
	expect(sharedResourceLink({ type: 'dashboard', id: 'local' })).toBeUndefined();
});

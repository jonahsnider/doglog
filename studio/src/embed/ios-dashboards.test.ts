import { connectedRobot, sharingScope } from '@/dashboards/scope';
import { importNativeDashboards } from './ios-import';
import { dashboardRows } from './ios-sidebar';
import { expect, test } from 'vite-plus/test';
import { getDashboardNotes, setDashboardNotes } from '@doglog/dashboards/dashboards/doc';
import { createPane, splitPane, panes, resizeSplit } from '@doglog/dashboards/panes/layout';
import { createWidget, widgetBindings } from '@doglog/dashboards/widgets/bindings';
import { widgetDefinitions } from '@doglog/dashboards/widgets/definitions';
import { cloudScope, cloudReadyStore, cloudSessionStore, type CloudSession } from '@/cloud/session';
import { createDashboard, getDashboard, getDoc } from '@/dashboards/dashboards';
import { setComputedEntry, getComputedEntries } from '@/dashboards/computed';
import { changeDashboard } from './ios-dashboards';

const base = {
	id: '',
	action: '',
	pane: '',
	value: '',
	entries: [],
	target: '',
	previous: '',
	side: 'right',
	direction: 'row',
} as const;

test('editing a phone pane preserves the original splits, other widgets, missing bindings, notes and formulas', () => {
	const graph = { ...createPane(), widget: createWidget(widgetDefinitions.graph, ['/A', '/Missing']) };
	const layout = splitPane(
		splitPane(graph, graph.id, 'row', { ...createPane(), widget: createWidget(widgetDefinitions.controller) }),
		graph.id,
		'column',
		{ ...createPane(), widget: createWidget(widgetDefinitions.notepad) },
	);
	const { id } = createDashboard('top', { layout });
	setComputedEntry(id, '/Double', { formula: '2' });
	setDashboardNotes(getDoc(id).doc, 'Pit notes');
	const before = getDashboard(id)!;
	const change = {
		...base,
		id,
		action: 'entries',
		pane: graph.id,
		value: 'graph',
		entries: ['/Missing', '/B'],
		previous: JSON.stringify(graph.widget),
	};
	changeDashboard(change);
	const after = getDashboard(id)!;
	expect(after.layout).toMatchObject({
		kind: 'split',
		id: layout.id,
		direction: 'row',
		children: [{ kind: 'split', direction: 'column' }, panes(before.layout)[2]],
	});
	const [first, second] = panes(after.layout);
	expect(second).toEqual(panes(before.layout)[1]);
	expect(widgetBindings(first!.widget)[0]).toEqual(widgetBindings(graph.widget)[1]);
	expect(widgetBindings(first!.widget).map((item) => item.name)).toEqual(['/Missing', '/B']);
	expect(getDashboardNotes(getDoc(id).doc).toString()).toBe('Pit notes');
	expect(getComputedEntries(id).get('/Double')?.formula).toBe('2');
	changeDashboard({ ...change, action: 'undo' });
	expect(getDashboard(id)?.layout).toEqual(before.layout);
	changeDashboard({ ...change, action: 'lock', value: 'true' });
	expect(() => changeDashboard(change)).toThrow(/locked/u);
});

test('moving and combining panes keeps the mixed layout in reading order', () => {
	const graph = { ...createPane(), widget: createWidget(widgetDefinitions.graph, ['/Speed']) };
	const notes = { ...createPane(), widget: createWidget(widgetDefinitions.notepad) };
	const empty = createPane();
	const layout = splitPane(splitPane(graph, graph.id, 'row', notes), graph.id, 'column', empty);
	const { id } = createDashboard('top', { layout });
	const edit = { ...base, id, entries: [] };
	changeDashboard({ ...edit, action: 'reorder', pane: empty.id, target: graph.id, side: 'left' });
	expect(dashboardRows().find((row) => row.id === id)).toMatchObject({
		mainWidget: 'notepad',
		panes: [{ id: empty.id }, { id: graph.id }, { id: notes.id }],
		rects: [
			{ paneId: empty.id, x: 0, y: 0 },
			{ paneId: graph.id, x: 0, y: 0.5 },
			{ paneId: notes.id, x: 0.5, y: 0 },
		],
	});
	const before = new Set(dashboardRows().map((row) => row.id));
	changeDashboard({ ...edit, action: 'detach', pane: notes.id });
	const detached = dashboardRows().find((row) => !before.has(row.id))!;
	expect(getDashboard(detached.id)?.layout).toEqual(notes);
	expect(panes(getDashboard(id)!.layout)).toEqual([empty, graph]);
	changeDashboard({ ...edit, action: 'combine', target: detached.id });
	expect(panes(getDashboard(id)!.layout)).toEqual([empty, graph, notes]);
	expect(getDashboard(detached.id)).toBeUndefined();
});

test('a locked dashboard allows notes and prevents structural undo', () => {
	const { id } = createDashboard();
	const edit = { ...base, id, entries: [] };
	changeDashboard({ ...edit, action: 'lock', value: 'true' });
	changeDashboard({ ...edit, action: 'notes', value: 'Check motor temperature' });
	expect(getDashboardNotes(getDoc(id).doc).toString()).toBe('Check motor temperature');
	expect(() => changeDashboard({ ...edit, action: 'undo' })).toThrow(/locked/u);
});

test('sharing follows verified team access, and unsharing keeps a private copy', ({ onTestFinished }) => {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Opaque IDs for an isolated team
	const session = { userId: 'user', teamId: 'team', membershipId: 'member' } as CloudSession;
	cloudSessionStore.set(session);
	cloudReadyStore.set(true);
	onTestFinished(() => {
		cloudReadyStore.set(false);
		cloudSessionStore.set(null);
	});
	const { id } = createDashboard();
	const share = { ...base, id, entries: [], action: 'share', target: cloudScope(session.teamId) };
	expect(() => changeDashboard(share)).toThrow(/Connect/u);
	changeDashboard(share, session.teamId);
	expect(dashboardRows().some((row) => row.id === id)).toBe(false);
	expect(dashboardRows(session.teamId).some((row) => row.id === id)).toBe(true);
	const edit = { ...share, action: 'rename', value: 'Shared', scope: cloudScope(session.teamId) };
	expect(() => changeDashboard(edit, 'other')).toThrow(/Reconnect/u);
	changeDashboard(edit, session.teamId);
	expect(getDashboard(id)?.name).toBe('Shared');
	const copy = changeDashboard({ ...edit, action: 'unshare' }, session.teamId);
	expect(copy).not.toBe(id);
	expect(getDashboard(copy!)).toMatchObject({ name: 'Shared', shared: false });
	expect(getDashboard(id)).toBeUndefined();
});

test('the phone minimap follows the desktop split sizes in pane order', () => {
	const first = createPane();
	const second = createPane();
	const third = createPane();
	const layout = splitPane(splitPane(first, first.id, 'row', third), first.id, 'column', second);
	const { id } = createDashboard('top', { layout: resizeSplit(layout, layout.id, [0.75, 0.25]) });
	expect(dashboardRows().find((row) => row.id === id)).toMatchObject({
		rects: [
			{ paneId: first.id, x: 0, y: 0, width: 0.75, height: 0.5 },
			{ paneId: second.id, x: 0, y: 0.5, width: 0.75, height: 0.5 },
			{ paneId: third.id, x: 0.75, y: 0, width: 0.25, height: 1 },
		],
	});
});

test('import keeps binding colors, splits long native lists and only runs once', () => {
	const items = [
		{
			id: 'test',
			title: 'Previous',
			panels: Array.from({ length: 5 }, (_, index) => ({
				kind: 'pane',
				widget: { type: 'graph', bindings: [{ entry: `/Signal${index}`, color: 2 }] },
			})),
		},
	];
	importNativeDashboards(items);
	const id = dashboardRows().find((row) => row.title === 'Previous')!.id;
	importNativeDashboards(items);
	const layout = getDashboard(id)!.layout;
	expect(dashboardRows().filter((row) => row.title === 'Previous')).toHaveLength(1);
	expect(layout).toMatchObject({ kind: 'split', direction: 'column' });
	expect(panes(layout).map((pane) => widgetBindings(pane.widget)[0])).toMatchObject(
		items[0]!.panels.map((_, index) => ({ name: `/Signal${index}`, color: 2 })),
	);
});

test('sharing a folder preserves its children and rejects edits after changing robots', ({ onTestFinished }) => {
	connectedRobot.set('first');
	onTestFinished(() => connectedRobot.set(undefined));
	const target = sharingScope()!;
	const folder = changeDashboard({ ...base, action: 'folder', value: 'Drive', entries: [] })!;
	const { id } = createDashboard();
	const input = { ...base, id, entries: [], target };
	changeDashboard({ ...input, action: 'move', parent: folder });
	changeDashboard({ ...input, action: 'share', id: folder });
	expect(dashboardRows().find((r) => r.id === id)).toMatchObject({ scope: target, depth: 1 });
	connectedRobot.set('second');
	expect(dashboardRows().some((r) => r.id === id)).toBe(false);
	expect(() => changeDashboard({ ...input, action: 'rename', scope: target, value: 'Stale' })).toThrow(/Reconnect/u);
});

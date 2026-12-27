import { connectedRobot, sharingScope } from '@/dashboards/scope';
import { importNativeDashboards } from './ios-import';
import { dashboardPreview, dashboardRows } from './ios-sidebar';
import { expect, test } from 'vite-plus/test';
import { getDashboardNotes, setDashboardNotes } from '@doglog/dashboards/dashboards/doc';
import { createPane, joinLayouts, maxPanesAlong, splitPane, panes, resizeSplit } from '@doglog/dashboards/panes/layout';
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
	direction: 'row',
} as const;

test.each([
	{ entries: [], expected: ['/console', '/messages', '/RealOutputs/Console'] },
	{ entries: ['/PyKit/RealOutputs/Console'], expected: ['/PyKit/RealOutputs/Console'] },
])('a phone console defaults to standard sources unless given $entries', ({ entries, expected }) => {
	const id = changeDashboard({ ...base, action: 'create', value: 'console', entries })!;
	const bindings = widgetBindings(panes(getDashboard(id)!.layout)[0]!.widget);
	expect(bindings.map((binding) => binding.name)).toEqual(expected);
});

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

test('switching a graph to Value keeps the first entry and undo restores the graph', () => {
	const entries = ['/Speed', '/Angle'];
	const graph = { ...createPane(), widget: createWidget(widgetDefinitions.graph, entries) };
	const { id } = createDashboard('top', { layout: graph });
	const change = { ...base, id, pane: graph.id, action: 'widget', value: 'value', entries };
	changeDashboard(change);
	expect(getDashboard(id)?.layout).toMatchObject({
		id: graph.id,
		widget: { type: 'value', config: { bindings: [{ name: '/Speed' }] } },
	});
	changeDashboard({ ...change, action: 'undo' });
	expect(getDashboard(id)?.layout).toEqual(graph);
});

const toggle = {
	...base,
	action: 'toggleEntry',
	checked: true,
	value: 'graph',
	entries: ['/A'],
	compatible: ['graph', 'value'],
};

test('the first checklist tap creates a focused widget and can be undone', () => {
	const id = changeDashboard(toggle)!;
	const pane = getDashboard(id)!.focusedPaneId!;
	expect(dashboardRows().find((row) => row.id === id)).toMatchObject({
		focus: pane,
		panes: [{ id: pane, type: 'graph', entries: ['/A'] }],
	});
	changeDashboard({ ...toggle, id, action: 'undo' });
	expect(getDashboard(id)?.layout).toEqual({ kind: 'pane', id: pane });
	expect(changeDashboard({ ...toggle, id, pane })).toBe(id);
	changeDashboard({ ...toggle, id, pane, action: 'remove' });
	const empty = getDashboard(id)!;
	expect(empty.layout).toEqual({ kind: 'pane', id: empty.focusedPaneId });
});

test('repeated checklist requests leave the binding and undo history unchanged', () => {
	const pane = { ...createPane(), widget: createWidget(widgetDefinitions.value, ['/A']) };
	const { id } = createDashboard('top', { layout: pane });
	const input = { ...toggle, id, pane: pane.id };
	expect(changeDashboard(input)).toBe(id);
	expect(changeDashboard({ ...input, checked: false, entries: ['/B'], value: '' })).toBe(id);
	expect(changeDashboard({ ...input, entries: ['/B'], value: '' })).toBe(id);
	expect(getDashboard(id)?.layout).toEqual(pane);
	expect(getDoc(id).canTravel('undo')).toBe(false);
});

test('checklist edits preserve options and missing bindings and undo each tap separately', () => {
	const widget = createWidget(widgetDefinitions.graph, ['/Missing'], { angleWrap: 'positive' });
	const graph = { ...createPane(), widget };
	const { id } = createDashboard('top', { layout: graph });
	const input = { ...toggle, id, pane: graph.id, value: 'value' };
	changeDashboard(input);
	const added = getDashboard(id)!.layout;
	expect(added).toMatchObject({
		widget: {
			type: 'graph',
			config: {
				options: { angleWrap: 'positive' },
				bindings: [widgetBindings(widget)[0], { name: '/A' }],
			},
		},
	});
	changeDashboard({ ...input, checked: false });
	expect(getDashboard(id)?.layout).toEqual(graph);
	changeDashboard({ ...input, checked: false, value: '', entries: ['/Missing'], compatible: [] });
	expect(getDashboard(id)?.layout).toMatchObject({
		widget: { type: 'graph', config: { bindings: [], options: { angleWrap: 'positive' } } },
	});
	changeDashboard({ ...input, action: 'undo' });
	expect(getDashboard(id)?.layout).toEqual(graph);
	changeDashboard({ ...input, action: 'undo' });
	expect(getDashboard(id)?.layout).toEqual(added);
	changeDashboard({ ...input, action: 'lock', value: 'true' });
	expect(() => changeDashboard({ ...input, checked: false })).toThrow(/locked/u);
	expect(getDashboard(id)?.layout).toEqual(added);
});

test.each([createWidget(widgetDefinitions.value, ['/B']), createWidget(widgetDefinitions.notepad)])(
	'a full or incompatible $type splits right in one undo step',
	(widget) => {
		const first = { ...createPane(), widget };
		const other = { ...createPane(), widget: createWidget(widgetDefinitions.graph, ['/A']) };
		const layout = splitPane(first, first.id, 'column', other);
		const { id } = createDashboard('top', { layout });
		const input = { ...toggle, id, pane: first.id, direction: 'column' as const };
		expect(changeDashboard(input)).toBe(id);
		const after = getDashboard(id)!;
		expect(after.layout).toMatchObject({
			direction: 'column',
			children: [
				{
					direction: 'row',
					children: [
						first,
						{ id: after.focusedPaneId, widget: { type: 'graph', config: { bindings: [{ name: '/A' }] } } },
					],
				},
				other,
			],
		});
		changeDashboard({ ...input, action: 'undo' });
		expect(getDashboard(id)?.layout).toEqual(layout);
	},
);

test('a checklist tap cannot replace another pane when no more fit to the right', () => {
	const target = { ...createPane(), widget: createWidget(widgetDefinitions.value, ['/B']) };
	const layout = joinLayouts([target, ...Array.from({ length: maxPanesAlong - 1 }, createPane)]);
	const { id } = createDashboard('top', { layout });
	expect(() => changeDashboard({ ...toggle, id, pane: target.id })).toThrow(/another pane or .*new dashboard/u);
	expect(getDashboard(id)?.layout).toEqual(layout);
	expect(getDoc(id).canTravel('undo')).toBe(false);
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
	const local = createDashboard();
	const rows = dashboardRows(session.teamId);
	const preview: unknown = JSON.parse(dashboardPreview(rows));
	expect(preview).not.toContainEqual(expect.objectContaining({ id }));
	const title = rows.find((row) => row.id === local.id)!.title;
	expect(preview).toContainEqual({ id: local.id, title, depth: 0, folder: false, locked: false });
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

test('mobile move menus distinguish nested and repeated folder names without renaming them', () => {
	const folder = (value: string) => changeDashboard({ ...base, action: 'folder', value, entries: [] })!;
	const parent = folder('Practice');
	const nested = folder('Logs');
	changeDashboard({ ...base, id: nested, action: 'move', parent, entries: [] });
	const first = folder('Logs');
	const second = folder('Logs');
	const rows = dashboardRows().filter((row) => [first, second, nested].includes(row.id));
	expect(rows.map((row) => row.title)).toEqual(['Logs', 'Logs', 'Logs']);
	expect(rows).toEqual(
		expect.arrayContaining([
			expect.objectContaining({ id: nested, destination: 'Practice / Logs' }),
			expect.objectContaining({ destination: 'Logs' }),
			expect.objectContaining({ destination: 'Logs (2)' }),
		]),
	);
});

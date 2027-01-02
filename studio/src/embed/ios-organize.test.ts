import { createPane, maxPanesAlong, type PaneNode, panes, splitPane } from '@doglog/dashboards/panes/layout';
import { afterEach, beforeEach, expect, test } from 'vite-plus/test';
import { cloudAccountStore, cloudReadyStore, cloudScope, cloudSessionStore, type CloudSession } from '@/cloud/session';
import { createDashboard, getDashboard } from '@/dashboards/dashboards';
import { changeDashboard } from './ios-dashboards';
import { dashboardPreview, dashboardRows } from './ios-sidebar';

const team = 'team';
const base = {
	id: '',
	action: '',
	pane: '',
	value: '',
	entries: [],
	target: '',
	previous: '',
	direction: 'row' as const,
};

beforeEach(() => {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Opaque IDs for an isolated team
	const session = { userId: 'user', teamId: team, membershipId: 'member' } as CloudSession;
	cloudAccountStore.set({ id: session.userId, displayName: null });
	cloudSessionStore.set(session);
	cloudReadyStore.set(true);
});

afterEach(() => {
	cloudReadyStore.set(false);
	cloudSessionStore.set(null);
	cloudAccountStore.set(null);
});

test.each([undefined, cloudScope(team)])('items added to a nested folder go to its top, in scope %s', (scope) => {
	const input = { ...base, scope };
	const season = changeDashboard({ ...input, action: 'folder', value: 'Season' }, team)!;
	const week = changeDashboard({ ...input, id: season, parent: season, action: 'folder', value: 'Week' }, team)!;
	const add = { ...input, id: week, parent: week, action: 'create' };
	const first = changeDashboard(add, team)!;
	const second = changeDashboard(add, team)!;
	const rows = dashboardRows().filter((row) => [season, week, first, second].includes(row.id));
	expect(rows.map(({ id, parent, scope: section }) => ({ id, parent, scope: section }))).toEqual([
		{ id: season, parent: undefined, scope },
		{ id: week, parent: season, scope },
		{ id: second, parent: week, scope },
		{ id: first, parent: week, scope },
	]);

	changeDashboard({ ...input, id: season, action: 'close' }, team);
	const before = dashboardRows().length;
	expect(() => changeDashboard(add, team)).toThrow(/no longer available/u);
	// Nothing is left at the top level
	expect(dashboardRows()).toHaveLength(before);
});

test.each([undefined, cloudScope(team)])('a new folder takes the place of its dashboard, in scope %s', (scope) => {
	const input = { ...base, scope };
	const season = changeDashboard({ ...input, action: 'folder', value: 'Season' }, team)!;
	const add = { ...input, id: season, parent: season, action: 'create' };
	const [last, middle, first] = [1, 2, 3].map(() => changeDashboard(add, team)!);
	changeDashboard({ ...input, id: middle!, action: 'folderWith', value: 'Week' }, team);

	const rows = dashboardRows();
	const { id: week } = rows.find((row) => row.title === 'Week')!;
	const parents = new Set<string | undefined>([season, week]);
	const inside = rows.filter((row) => parents.has(row.parent));
	expect(inside.map(({ id, parent }) => ({ id, parent }))).toEqual([
		{ id: first, parent: season },
		{ id: week, parent: season },
		{ id: middle, parent: week },
		{ id: last, parent: season },
	]);
	changeDashboard({ ...input, id: season, action: 'close' }, team);
});

test.each([undefined, cloudScope(team)])('ungrouping a folder keeps its dashboards open, in scope %s', (scope) => {
	const input = { ...base, scope };
	const week = changeDashboard({ ...input, action: 'folder', value: 'Week' }, team)!;
	const id = changeDashboard({ ...input, id: week, parent: week, action: 'create' }, team)!;
	changeDashboard({ ...input, id: week, action: 'ungroup' }, team);
	const rows = dashboardRows();
	expect(rows.some((row) => row.id === week)).toBe(false);
	expect(rows.find((row) => row.id === id)).toMatchObject({ scope });
	expect(rows.find((row) => row.id === id)?.parent).toBeUndefined();
});

test('a new folder with a shared dashboard needs a connection', () => {
	const scope = cloudScope(team);
	const id = changeDashboard({ ...base, scope, action: 'create' }, team)!;
	const before = dashboardRows();
	expect(() => changeDashboard({ ...base, scope, id, action: 'folderWith', value: 'Week' })).toThrow(/Reconnect/u);
	expect(dashboardRows()).toEqual(before);
});

test('stopping sharing a folder returns the private copy of the dashboard shown', () => {
	const input = { ...base, scope: cloudScope(team) };
	const season = changeDashboard({ ...input, action: 'folder', value: 'Season' }, team)!;
	const week = changeDashboard({ ...input, id: season, parent: season, action: 'folder', value: 'Week' }, team)!;
	const add = { ...input, action: 'create' };
	changeDashboard({ ...add, id: season, parent: season }, team);
	const shown = changeDashboard({ ...add, id: week, parent: week }, team)!;
	changeDashboard({ ...input, id: shown, action: 'rename', value: 'Shown' }, team);

	const copy = changeDashboard({ ...input, id: season, action: 'unshare', target: shown }, team)!;
	expect(copy).not.toBe(shown);
	expect(getDashboard(copy)).toMatchObject({ name: 'Shown', shared: false });
});

test('stopping sharing a folder leaves a dashboard outside it shown', () => {
	const input = { ...base, scope: cloudScope(team) };
	const season = changeDashboard({ ...input, action: 'folder', value: 'Season' }, team)!;
	changeDashboard({ ...input, id: season, parent: season, action: 'create' }, team);
	const { id: target } = createDashboard();
	expect(changeDashboard({ ...input, id: season, action: 'unshare', target }, team)).toBeUndefined();
});

test('adding to a shared folder needs a connection', () => {
	const scope = cloudScope(team);
	const id = changeDashboard({ ...base, scope, action: 'folder', value: 'Season' }, team)!;
	const before = dashboardRows().length;
	expect(() => changeDashboard({ ...base, scope, id, parent: id, action: 'create' })).toThrow(/Reconnect/u);
	expect(dashboardRows()).toHaveLength(before);
});

test('a full row reports that its panes can still split down', () => {
	let layout: PaneNode = createPane();
	const { id: pane } = layout;
	for (let i = 1; i < maxPanesAlong; i++) {
		layout = splitPane(layout, pane, 'row', createPane());
	}
	const { id } = createDashboard('top', { layout });
	const rows = dashboardRows().filter((row) => row.id === id);
	const expected = panes(layout).map(() => ({ right: false, down: true }));
	expect(rows).toMatchObject([{ panes: expected }]);
	expect(JSON.parse(dashboardPreview(rows))).toMatchObject([{ panes: expected }]);
	changeDashboard({ ...base, id, pane, action: 'split', direction: 'column' });
	expect(panes(getDashboard(id)!.layout)).toHaveLength(maxPanesAlong + 1);
});

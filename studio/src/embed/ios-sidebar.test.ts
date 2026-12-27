import { createPane } from '@doglog/dashboards/panes/layout';
import { createWidget } from '@doglog/dashboards/widgets/bindings';
import { widgetDefinitions } from '@doglog/dashboards/widgets/definitions';
import { expect, test } from 'vite-plus/test';
import { cloudAccountStore, cloudScope, cloudReadyStore, cloudSessionStore, type CloudSession } from '@/cloud/session';
import { createDashboard, getDashboard } from '@/dashboards/dashboards';
import { shareDashboards } from '@/dashboards/sharing';
import { dashboardPreview, dashboardRows } from './ios-sidebar';
import { changeDashboard } from './ios-dashboards';

test('mobile lists and edits cached team dashboards before reconnecting, only for the saved account', ({
	onTestFinished,
}) => {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Opaque IDs for an isolated team
	const session = { userId: 'user', teamId: 'team', membershipId: 'member' } as CloudSession;
	cloudAccountStore.set({ id: session.userId, displayName: null });
	cloudSessionStore.set(session);
	cloudReadyStore.set(true);
	onTestFinished(() => {
		cloudReadyStore.set(false);
		cloudSessionStore.set(null);
		cloudAccountStore.set(null);
	});
	const { id } = createDashboard();
	shareDashboards([id]);
	cloudReadyStore.set(false);
	const scope = cloudScope(session.teamId);
	const edit = {
		id,
		scope,
		action: 'rename',
		value: 'Offline',
		entries: [],
		pane: '',
		previous: '',
		target: '',
		direction: 'row' as const,
	};
	changeDashboard(edit);
	expect(getDashboard(id)?.name).toBe('Offline');
	expect(() => changeDashboard({ ...edit, action: 'unshare' })).toThrow(/Reconnect/u);
	expect(() => changeDashboard({ ...edit, action: 'close' })).toThrow(/Reconnect/u);
	const local = createDashboard();
	const rows = dashboardRows();
	const preview: unknown = JSON.parse(dashboardPreview(rows));
	expect(preview).toContainEqual(expect.objectContaining({ id, scope, title: 'Offline' }));
	const title = rows.find((row) => row.id === local.id)!.title;
	expect(preview).toContainEqual(
		expect.objectContaining({ id: local.id, title, depth: 0, folder: false, locked: false }),
	);

	cloudAccountStore.set({ displayName: null });
	expect(dashboardRows().some((row) => row.id === id)).toBe(false);
	cloudAccountStore.set(null);
	expect(() => changeDashboard(edit)).toThrow(/Reconnect/u);
	expect(dashboardRows().some((row) => row.id === id)).toBe(false);
	cloudAccountStore.set({ id: session.userId, displayName: null });
	cloudSessionStore.set(null);
	expect(dashboardRows().some((row) => row.id === id)).toBe(false);
});

test('the preview can show the same pane controls without storing bindings', () => {
	const layout = { ...createPane(), widget: createWidget(widgetDefinitions.graph, ['/Voltage']) };
	const { id } = createDashboard('top', { layout });
	const preview = dashboardPreview(dashboardRows().filter((row) => row.id === id));
	expect(JSON.parse(preview)).toMatchObject([
		{ panes: [{ options: true, hasEntries: true, right: true, entries: [] }] },
	]);
	expect(preview).not.toContain('/Voltage');
});

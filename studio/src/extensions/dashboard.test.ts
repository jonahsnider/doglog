import { ZodError } from 'zod';
import { expect, test } from 'vite-plus/test';
import { createDashboard, deleteDashboard, getDoc, undoDashboard } from '@/dashboards/dashboards';
import { zoomPane } from '@/dashboards/pane-state';
import { getZoomedPane } from '@/dashboards/panes';
import { requireDashboard } from '@/dashboards/operations';
import { setDashboardLocked } from '@doglog/dashboards/dashboards/doc';
import { requestDashboard } from './dashboard';

test('extension edits use the shown dashboard and its undo history', async ({ onTestFinished }) => {
	const { id } = createDashboard();
	onTestFinished(() => deleteDashboard(id));
	const current = await requestDashboard({ action: 'get' }, id);
	const paneId = current.focusedPaneId;
	const added = await requestDashboard(
		{ action: 'add', paneId, direction: 'row', widget: { type: 'graph', bindings: [{ entry: '/Speed' }] } },
		id,
	);
	const graph = added.focusedPaneId;
	expect(graph).not.toBe(paneId);
	expect(added.layout).toMatchObject({
		kind: 'split',
		children: [{ id: paneId }, { id: graph, widget: { type: 'graph', bindings: [{ entry: '/Speed' }] } }],
	});
	const updated = await requestDashboard({ action: 'update', paneId, widget: { type: 'field' } }, id);
	expect(updated.layout).toMatchObject({ children: [{ widget: { type: 'field' } }, { id: graph }] });
	const moved = await requestDashboard({ action: 'move', paneId: graph, targetPaneId: paneId, side: 'top' }, id);
	expect(moved.layout).toMatchObject({ direction: 'column', children: [{ id: graph }, { id: paneId }] });
	zoomPane(id, graph);
	await expect(requestDashboard({ action: 'focus', paneId }, id)).resolves.toMatchObject({ focusedPaneId: paneId });
	expect(getZoomedPane(requireDashboard(id))).toBeUndefined();
	await expect(requestDashboard({ action: 'close', paneId: graph }, id)).resolves.toMatchObject({
		layout: { kind: 'pane', id: paneId },
	});
	undoDashboard(id);
	await expect(requestDashboard({ action: 'get' }, id)).resolves.toMatchObject({ layout: moved.layout });
});

test('extensions cannot edit a hidden or locked dashboard, override the target, share or delete', async ({
	onTestFinished,
}) => {
	const { id } = createDashboard();
	onTestFinished(() => deleteDashboard(id));
	const current = await requestDashboard({ action: 'get' }, id);
	const action = { action: 'update', paneId: current.focusedPaneId, widget: { type: 'graph' } };
	await expect(requestDashboard(action, id, 'hidden')).rejects.toThrow('visible');
	const invalidRequests = [
		{ ...action, dashboardId: 'another' },
		{ action: 'delete' },
		{ action: 'create', shared: true },
		{ action: 'create', layout: { kind: 'split', direction: 'row', children: [] } },
	];
	await Promise.all(invalidRequests.map((invalid) => expect(requestDashboard(invalid, id)).rejects.toThrow(ZodError)));
	setDashboardLocked(getDoc(id).doc, true);
	await expect(requestDashboard(action, id)).rejects.toThrow('locked');
	await expect(requestDashboard({ action: 'get' }, id)).resolves.toMatchObject({
		locked: true,
		layout: current.layout,
	});
	setDashboardLocked(getDoc(id).doc, false);
});

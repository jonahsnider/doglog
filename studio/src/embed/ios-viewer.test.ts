import { expect, test, vi } from 'vite-plus/test';
import { updateDashboard } from '@/dashboards/dashboards';
import { createPane, setPaneWidget, splitPane } from '@doglog/dashboards/panes/layout';
import { createWidget } from '@doglog/dashboards/widgets/bindings';
import { widgetDefinitions } from '@doglog/dashboards/widgets/definitions';
import { viewerControls } from './ios-viewer';

test('edits in a split viewer send the previous widget for the changed pane only', async () => {
	const left = { ...createPane(), widget: createWidget(widgetDefinitions.graph, ['/A']) };
	const right = { ...createPane(), widget: createWidget(widgetDefinitions.graph, ['/B']) };
	const layout = splitPane(left, left.id, 'row', right);
	const changes: unknown[] = [];
	const viewer = viewerControls(vi.fn(), vi.fn<() => void>());
	await viewer.show(layout, false, [], {}, (key, before, after) => {
		changes.push([key, JSON.parse(before), JSON.parse(after)]);
	});
	const widget = createWidget(widgetDefinitions.graph, ['/C']);
	updateDashboard('viewer', (dashboard) => ({
		...dashboard,
		layout: setPaneWidget(dashboard.layout, right.id, widget),
	}));
	expect(changes).toEqual([[right.id, right.widget, widget]]);
});

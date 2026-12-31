import { expect, test } from 'vite-plus/test';
import { createPane, joinLayouts, resizeSplit, splitPane } from '@doglog/dashboards/panes/layout';
import { paneRects, zoomedPaneRects } from '@/panes/pane-highlights';

test('zooming a nested pane moves the others past the edges they are nearest, still beside it', () => {
	const [left, top, bottom, right] = [createPane(), createPane(), createPane(), createPane()];
	const split = splitPane(top, top.id, 'column', bottom);
	const column = resizeSplit(split, split.id, [0.4, 0.6]);
	const joined = joinLayouts([left, column, right]);
	const layout = resizeSplit(joined, joined.id, [0.25, 0.5, 0.25]);
	expect(zoomedPaneRects(paneRects(layout), top.id)).toEqual([
		{ paneId: left.id, x: -0.25, y: 0, width: 0.25, height: 1 },
		{ paneId: top.id, x: 0, y: 0, width: 1, height: 1 },
		{ paneId: bottom.id, x: 0.25, y: 1, width: 0.5, height: 0.6 },
		{ paneId: right.id, x: 1, y: 0, width: 0.25, height: 1 },
	]);
});

import { expect, test } from 'vite-plus/test';
import {
	getDashboardNotes,
	readDashboardDoc,
	setDashboardNotes,
	writeDashboardDoc,
} from '@doglog/dashboards/dashboards/doc';
import { loadDashboardDoc } from './saved-doc.ts';
import { createPane, setPaneWidget } from '@doglog/dashboards/panes/layout';

test('closing and undoing a Notepad pane leaves the dashboard notes intact', () => {
	const pane = { ...createPane(), widget: { type: 'notepad', config: {} } };
	const dashboard = loadDashboardDoc('notepad-layout-undo', () => undefined, { layout: pane });
	const { doc } = dashboard;
	setDashboardNotes(doc, 'Try a lower kP');
	writeDashboardDoc(doc, { layout: setPaneWidget(pane, pane.id, undefined) });
	doc.commit();
	expect(getDashboardNotes(doc).toString()).toBe('Try a lower kP');
	expect(dashboard.travel('undo')).not.toBe(false);
	expect(readDashboardDoc(doc).layout).toEqual(pane);
	expect(dashboard.travel('undo')).toBe(false);
	expect(getDashboardNotes(doc).toString()).toBe('Try a lower kP');
});

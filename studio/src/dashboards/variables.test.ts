import { expect, test } from 'vite-plus/test';
import { copyNotesAndComputed, setDashboardLocked } from '@doglog/dashboards/dashboards/doc';
import { createDashboard, getDoc } from './dashboards';
import { getDashboardVariables, setDashboardVariable } from './variables';

test('temporary selections stay in one dashboard and never reach its copy', () => {
	const first = createDashboard().id;
	const second = createDashboard().id;
	const read = () => getDashboardVariables(first).get('shot');
	setDashboardVariable(first, 'shot', '{"id":2}', true);
	setDashboardVariable(first, 'shot', '{"id":5}', false);
	expect(read()).toEqual({ id: 5 });
	expect(getDashboardVariables(second).size).toBe(0);
	copyNotesAndComputed(getDoc(first).doc, getDoc(second).doc);
	expect(getDashboardVariables(second).get('shot')).toEqual({ id: 2 });
	setDashboardVariable(first, 'shot', undefined, false);
	expect(read()).toEqual({ id: 2 });
	setDashboardVariable(first, 'shot', undefined, true);
	expect(read()).toBeUndefined();
});

test('locked dashboards accept local changes but protect saved variables', () => {
	const { id } = createDashboard();
	setDashboardVariable(id, 'speed', '0', true);
	setDashboardLocked(getDoc(id).doc, true);
	setDashboardVariable(id, 'speed', '1', true);
	expect(getDashboardVariables(id).get('speed')).toBe(0);
	setDashboardVariable(id, 'speed', '2', false);
	expect(getDashboardVariables(id).get('speed')).toBe(2);
});

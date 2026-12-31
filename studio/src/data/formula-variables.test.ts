import { expect, test } from 'vite-plus/test';
import { checkComputed } from '@/computed/check';
import { draftEntry, dashboardDraft } from '@/computed/preview';
import { DataSet } from './data-set';
import { formulaEntries } from './formula-variables';

test('changing a dashboard variable updates the entire source and keeps unrelated formulas cached', () => {
	const data = new DataSet(() => {});
	const speed = data.addEntry('/Speed', 'double');
	data.addSample(speed, 1000, 2);
	data.addSample(speed, 2000, 4);
	const formula = 'Variables.target - `Speed`';
	const formulas = new Map([
		['/Error', { formula }],
		['/Double', { formula: '`Speed` * 2' }],
	]);
	data.setDefinedFormulas(formulas, new Map([['target', 10]]));
	expect(checkComputed(formulaEntries(data), { name: '/Error', formula })).toMatchObject({ errors: [], warnings: [] });
	const error = data.entries.get('/Error')!;
	const other = data.entries.get('/Double')!;
	const rewrites = other.samples.rewrites;
	expect(error.samples.values()).toEqual([8, 6]);
	const original = error.samples.rewrites;
	data.setDefinedFormulas(
		formulas,
		new Map([
			['target', 10],
			['extra', 3],
		]),
	);
	expect(error.samples.rewrites).toBe(original);
	data.setDefinedFormulas(formulas, new Map([['target', 20]]));
	expect(error.samples.values()).toEqual([18, 16]);
	expect(data.entries.get('/Double')).toBe(other);
	expect(other.samples.rewrites).toBe(rewrites);
	data.shift(-2000);
	expect(error.samples.valueAt(-1000)).toBe(18);
	data.setDefinedFormulas(formulas, new Map());
	expect(error.samples).toHaveLength(0);
	expect(checkComputed(formulaEntries(data), { name: '/Error', formula }).warnings).toMatchObject([
		{ code: 'missing-entry' },
	]);
});

test('a draft tracks changes to boolean and string variables, and gives logged entries priority', () => {
	const data = new DataSet(() => {});
	const active = data.addEntry('/Active', 'boolean');
	data.addSample(active, 1000, true);
	const formula = 'Variables.enabled && Variables.mode == "auto" && `Active`';
	const update = (enabled: unknown, mode: string) =>
		data.setDefinedFormulas(
			new Map(),
			new Map<string, unknown>([
				['enabled', enabled],
				['mode', mode],
			]),
		);
	update(true, 'auto');
	const draft = draftEntry(data, '/Ready', formula, undefined);
	expect(draft.samples.values()).toEqual([true]);
	update(false, 'auto');
	expect(draft.samples.values()).toEqual([false]);
	update(true, 'teleop');
	expect(draft.samples.values()).toEqual([false]);
	update({}, 'auto');
	expect(draft.problem).toBeDefined();
	update(true, 'auto');
	const logged = data.addEntry('/Variables/enabled', 'boolean');
	data.addSample(logged, 1000, false);
	expect(draft.samples.values()).toEqual([false]);
	expect(formulaEntries(data).get('/Variables/enabled')).toBe(logged);
});

test('an agent can preview another dashboard without changing the visible formulas', () => {
	const data = new DataSet(() => {});
	data.addSample(data.addEntry('/Speed', 'double'), 100, 2);
	const formulas = new Map([['/Error', { formula: 'Variables.target - `Speed`' }]]);
	data.setDefinedFormulas(formulas, new Map([['target', 10]]));
	const draft = dashboardDraft(data, formulas, new Map([['target', 20]]));
	expect(draftEntry(draft, '/Double', '`Error` * 2', undefined).samples.values()).toEqual([36]);
	expect(data.entries.get('/Error')!.samples.values()).toEqual([8]);
});

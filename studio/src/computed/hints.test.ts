import { expect, test } from 'vite-plus/test';
import { formulaSteps, unitHints } from '@/computed/hints';
import { valueAt } from '@/computed/preview';
import { DataSet } from '@/data/data-set';
import { createSamples } from '@/data/samples';
import { inferUnit } from '@doglog/dashboards/data/units';

function arm(): DataSet {
	const data = new DataSet(() => {});
	const position = createSamples('number');
	position.push(0, 0.0254);
	data.addEntry('/Arm/Position', 'double', position, { unit: 'm' });
	const target = createSamples('number');
	target.push(0, 1);
	data.addEntry('/Arm/Target', 'double', target, { unit: 'm' });
	data.publish();
	return data;
}

test('each definition is calculated on its own, in its own unit, from the definitions before it', () => {
	const formula = 'scaled = Arm.Position * 100\nhalf = scaled / 2\nhalf - Arm.Target';
	const steps = formulaSteps(arm(), '/Arm/Error', formula);

	expect(steps.map(({ at }) => formula.slice(0, at).split('\n').length)).toEqual([1, 2]);
	expect(steps.map(({ entry }) => inferUnit(entry)?.label)).toEqual(['m', 'm']);
	expect(valueAt(steps[0]!.entry, 0)).toBeCloseTo(2.54);
	expect(valueAt(steps[1]!.entry, 0)).toBeCloseTo(1.27);
});

test('entries without a written unit are hinted with the unit they have', () => {
	const formula = 'Arm.Position[in] - Arm.Target';
	expect(unitHints(arm().entries, '/Arm/Error', formula)).toEqual([{ at: formula.length, text: '[m]', kind: 'unit' }]);
});

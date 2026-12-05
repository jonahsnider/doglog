import { expect, test } from 'vite-plus/test';
import { checkComputed } from '@/computed/check';
import { DataSet } from '@/data/data-set';
import { createSamples } from '@/data/samples';

function source(): DataSet {
	const data = new DataSet(() => {});
	const samples = createSamples('number');
	samples.push(0, 1);
	data.addEntry('/Telemetry/Arm/Position', 'double', samples, { unit: 'm' });
	data.addEntry('/Telemetry/Arm/Name', 'string');
	data.addEntry('/Telemetry/Arm/Setpoints', 'double[]');
	return data;
}

test('formulas are checked against the entries they use, under the folders of their name', () => {
	const result = checkComputed(source().entries, {
		name: '/Telemetry/Arm/Inches',
		formula: 'Arm.Position',
		unit: 'in',
	});
	expect(result).toMatchObject({
		errors: [],
		warnings: [],
		inputs: [{ path: '/Arm/Position', entry: '/Telemetry/Arm/Position' }],
		type: 'number',
		unit: 'in',
	});
});

test('missing inputs are warnings at their place in the formula, other problems are errors', () => {
	const data = source();
	const missing = checkComputed(data.entries, { name: '/Telemetry/A', formula: 'abs(Arm.Velocity) + Arm.Position' });
	expect(missing.errors).toEqual([]);
	expect(missing.warnings).toMatchObject([{ code: 'missing-entry', from: 4, to: 16, text: 'Arm.Velocity' }]);

	const wrong = checkComputed(data.entries, {
		name: '/Telemetry/Arm/Name',
		formula: 'Arm.Setpoints',
		unit: 'furlongs',
	});
	expect(wrong.errors.map(({ code, field }) => [code, field])).toEqual([
		['name', 'name'],
		['unit', 'unit'],
		['input-type', undefined],
	]);

	const dimension = checkComputed(data.entries, { name: '/Telemetry/A', formula: 'Arm.Position', unit: 's' });
	expect(dimension.errors.map(({ code }) => code)).toEqual(['unit']);

	const syntax = checkComputed(data.entries, { name: '/Telemetry/A', formula: 'Arm.Position +' });
	expect(syntax.errors.map(({ code }) => code)).toEqual(['syntax']);
});

test('an entry the dashboard defines can be replaced', () => {
	const data = source();
	data.setDefinedFormulas(new Map([['/Telemetry/Arm/Inches', { formula: 'Arm.Position' }]]));
	expect(checkComputed(data.entries, { name: '/Telemetry/Arm/Inches', formula: 'Arm.Position * 2' }).errors).toEqual(
		[],
	);
});

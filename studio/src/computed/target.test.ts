import { expect, test } from 'vite-plus/test';
import { checkTarget, joinTarget, splitTarget } from '@/computed/target';
import { DataSet } from '@/data/data-set';
import { createSamples } from '@/data/samples';

test("the last statement's target is the entry's name and unit", () => {
	const text = 'v = abs(`Drive/Velocity [m]`)\nDrive.SpeedFt[ft/s] = v * 2';
	expect(splitTarget(text)).toMatchObject({
		name: '/Drive/SpeedFt',
		unit: 'ft/s',
		saved: 'v = abs(`Drive/Velocity [m]`)\nv * 2',
		nameSpan: { from: 30, to: 43 },
		unitSpan: { from: 43, to: 49 },
	});
	// Problems keep their place in the text
	expect(splitTarget(text).formula).toHaveLength(text.length);

	expect(splitTarget('v = 1; `/My Entry` = v').name).toBe('/My Entry');
	expect(splitTarget('a = 1;\n\tDrive.X = a\n\n').name).toBe('/Drive/X');
});

test("comparisons, local names, and earlier lines aren't targets", () => {
	expect(splitTarget('Drive.X == 1').name).toBeUndefined();
	expect(splitTarget('v = Drive.X').name).toBeUndefined();
	expect(splitTarget('Drive.Y = 1\nDrive.X').name).toBeUndefined();
});

test('saved entries are written back with their target', () => {
	const text = joinTarget('/Drive/Speed (m/s)', 'v = Drive.X\nabs(v)', 'in');
	expect(text).toBe('v = Drive.X\n`/Drive/Speed (m/s)`[in] = abs(v)');
	expect(splitTarget(text)).toMatchObject({ name: '/Drive/Speed (m/s)', unit: 'in', saved: 'v = Drive.X\nabs(v)' });
});

test('problems with the name and unit are placed on them', () => {
	const data = new DataSet(() => {});
	const samples = createSamples('number');
	samples.push(0, 1);
	data.addEntry('/Arm/Position', 'double', samples, { unit: 'm' });
	const { result } = checkTarget(data.entries, 'Arm.Position[furlongs] = Arm.Position');
	expect(result.errors.map(({ code, text }) => [code, text])).toEqual([
		['name', 'Arm.Position'],
		['unit', '[furlongs]'],
	]);
	expect(checkTarget(data.entries, 'Arm.Position * 2').result.errors.map(({ code }) => code)).toEqual(['name']);
});

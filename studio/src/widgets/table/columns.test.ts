import { expect, test } from 'vite-plus/test';
import { parseStructSpecification } from 'wpilog-parser';
import { DataSet } from '@/data/data-set';
import { formatValue } from '@/data/format-value';
import { preferredTargets } from '@/preferred-units';
import { fieldAt, tableColumns } from './columns';

test('collapsed and expanded poses keep coordinates in meters and convert the heading', () => {
	const data = new DataSet(() => {});
	const entry = data.addEntry('Pose', 'struct:Pose2d');
	const pose = { translation: { x: 1, y: 2 }, rotation: { value: Math.PI } };
	entry.samples.push(10, pose);
	data.addStructSchema('Pose2d', parseStructSpecification('Translation2d translation;Rotation2d rotation'));
	data.addStructSchema('Translation2d', parseStructSpecification('double x;double y'));
	data.addStructSchema('Rotation2d', parseStructSpecification('double value'));
	data.publish();
	const columns = (...paths: string[]) =>
		tableColumns(
			[{ id: 'p', name: 'Pose', entry, source: undefined, others: [] }],
			[{ data, map: data.entries }],
			preferredTargets({ distance: 'ft', angle: 'deg' }),
			new Set(paths),
			10,
		).leaves;
	expect(formatValue(pose, columns()[0]?.format)).toBe('translation: {x: 1 m, y: 2 m}, rotation: {value: 180 deg}');
	const expanded = columns('p', 'p.translation', 'p.rotation');
	expect(expanded.map(({ format, fields }) => [format?.label, formatValue(fieldAt(pose, fields), format)])).toEqual([
		['m', '1'],
		['m', '2'],
		['deg', '180'],
	]);
	expect(pose.rotation.value).toBe(Math.PI);
});

test('array columns and their elements use the same temperature conversion', () => {
	const data = new DataSet(() => {});
	const entry = data.addEntry('Temperatures', 'double[]', undefined, { unit: '°C' });
	entry.samples.push(10, [0, 100]);
	data.publish();
	const columns = (paths: string[]) =>
		tableColumns(
			[{ id: 't', name: entry.name, entry, source: undefined, others: [] }],
			[{ data, map: data.entries }],
			preferredTargets({ temperature: '°F' }),
			new Set(paths),
			10,
		).leaves;
	expect(formatValue(entry.samples.value(0), columns([])[0]?.format)).toBe('[32, 212]');
	expect(
		columns(['t']).map(({ format, fields }) => formatValue(fieldAt(entry.samples.value(0), fields), format)),
	).toEqual(['32', '212']);
});

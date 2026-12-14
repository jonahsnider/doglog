import { expect, test } from 'vite-plus/test';
import { deviceNamesSchema } from '@doglog/dashboards/three/project-schema';
import { configuredRows, deviceRows, validateDevices, copyCsv } from './devices';
import { mergeSheet, readSheet } from './device-import';

const motor = { bus: 'rio', id: '5', type: 'TalonFX' };
const encoder = { bus: 'rio', id: '5', type: 'CANcoder' };

test('a single observation infers a type without pinning it, shared IDs require a choice', () => {
	const configured = configuredRows({ rio: { 5: 'Wheel' } });
	const inferred = deviceRows(configured, [motor]);
	expect(inferred).toMatchObject([{ locked: true, type: '', inferred: 'TalonFX' }]);
	expect(validateDevices(inferred).devices).toEqual({ rio: { 5: 'Wheel' } });
	const shared = deviceRows(configured, [motor, encoder]);
	expect(shared).toMatchObject([{ ambiguous: true }, { type: 'TalonFX', name: '' }, { type: 'CANcoder', name: '' }]);
	expect(deviceNamesSchema.safeParse({ rio: { 5: 'Wheel', 'CANcoder-5': 'Angle' } }).success).toBe(false);
	expect(deviceNamesSchema.safeParse({ rio: { 5: 'Wheel' }, drive: { 'CANcoder-5': 'Angle' } }).success).toBe(true);
});

test('import maps reordered headers, preserves unrelated devices and existing explicit types', () => {
	const existing = configuredRows({ rio: { 'TalonFX-5': 'Wheel', 6: 'Arm' } });
	const { records, mapping } = readSheet('Notes\tCAN ID\tDevice Name\nUpdated\t5\tDrive/Left\nNew\t7\tDrive/Right');
	const result = mergeSheet(existing, [motor], records.slice(1), mapping, 'rio');
	expect(result.valid).toBe(true);
	expect(result.preview[0]?.previous?.name).toBe('Wheel');
	expect(validateDevices(result.rows).devices).toEqual({
		rio: { 'TalonFX-5': 'Drive/Left', 6: 'Arm', 7: 'Drive/Right' },
	});
});

test('CSV round trips quoted names, grouped names and both key formats', () => {
	const devices = { rio: { 1: 'Intake, "left"', 'CANcoder-5': 'Drive/Angle', 'TalonFX-5': 'Drive/Motor' } };
	const { records, mapping } = readSheet(copyCsv(configuredRows(devices)));
	const result = mergeSheet([], [], records.slice(1), mapping, 'rio');
	expect(result.valid).toBe(true);
	expect(validateDevices(result.rows).devices).toEqual(devices);
});

test.each(['A,1\nB,1', 'A,1\nA/B,2', 'A,1\nB,63', 'Wheel,5', 'TalonFX-3,2'])(
	'rejects whole batch with duplicate, invalid or ambiguous data %s',
	(text) => {
		const { records, mapping } = readSheet(text);
		const result = mergeSheet([], [motor, encoder], records, mapping, 'rio');
		expect(result.valid).toBe(false);
		expect(result.preview.some((item) => item.error !== '')).toBe(true);
	},
);

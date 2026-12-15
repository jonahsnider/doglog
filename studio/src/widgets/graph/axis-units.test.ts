import { expect, test } from 'vite-plus/test';
import type { Entry } from '@/data/data-store';
import { FieldEntry } from '@/data/field-entry';
import { createSamples } from '@/data/samples';
import { defaultUnits } from '@/preferred-units';
import { changeAcross } from './format';
import { seriesUnits } from './axis-units';

function line(id: string, unit?: string) {
	const entry: Entry = {
		name: id,
		type: 'double',
		kind: 'number',
		samples: createSamples('number'),
		metadata: { unit },
	};
	return { id, entry, role: undefined };
}

test('automatic defaults depend on the region, independently of language', () => {
	expect(defaultUnits('es-US')).toMatchObject({ distance: 'ft', linearVelocity: 'ft/s', temperature: '°F' });
	expect(defaultUnits('en-CA')).toMatchObject({ distance: 'm', linearVelocity: 'm/s', temperature: '°C' });
});

test('angles and angular velocities default to degrees and RPM unless shown as logged', () => {
	const lines = [line('Heading', 'rad'), { ...line('Spin', 'rad/s'), role: { id: 'right', label: 'Right' } }];
	const { axes, units } = seriesUnits(lines, {});
	expect(axes).toEqual({ y: 'deg', y2: 'rpm' });
	expect(units.get('Heading')?.convert(Math.PI)).toBeCloseTo(180);
	expect(units.get('Spin')?.convert(2 * Math.PI)).toBeCloseTo(60);
	expect(seriesUnits(lines, { angle: 'logged', angularVelocity: 'logged' }).axes).toEqual({ y: 'rad', y2: 'rad/s' });
});

test('mixed entries use independent preferences and leave other quantities alone', () => {
	const { axes, units } = seriesUnits(
		[line('Motor', '°C'), line('Speed', 'ft/s'), line('WheelRPM'), line('Battery', 'V'), line('Unknown')],
		{ temperature: '°F', linearVelocity: 'm/s', angularVelocity: 'rad/s' },
	);
	expect(axes.y).toBe('°F');
	expect(units.get('Motor')?.convert(0)).toBeCloseTo(32);
	expect(units.get('Speed')?.convert(10)).toBeCloseTo(3.048);
	expect(units.get('WheelRPM')?.convert(60)).toBeCloseTo(2 * Math.PI);
	expect(units.get('Battery')?.label).toBe('V');
	expect(units.get('Unknown')?.label).toBeUndefined();
});

test('pose coordinates keep a shared axis in meters without locking the heading', () => {
	const pose: Entry = {
		name: 'Pose',
		type: 'struct:Pose2d',
		kind: 'struct',
		samples: createSamples('struct'),
		metadata: {},
	};
	const { axes, units } = seriesUnits(
		[
			line('Distance', 'ft'),
			{ id: 'x', entry: new FieldEntry(pose, ['translation', 'x'], 'double', 'm'), role: undefined },
			{
				id: 'heading',
				entry: new FieldEntry(pose, ['rotation', 'value'], 'double', 'rad'),
				role: { id: 'right', label: 'Right' },
			},
		],
		{ distance: 'in', angle: 'deg' },
	);
	expect(axes).toEqual({ y: 'm', y2: 'deg' });
	expect(units.get('Distance')?.convert(1)).toBeCloseTo(0.3048);
	expect(units.get('heading')?.convert(Math.PI)).toBeCloseTo(180);
});

test('as logged keeps the first unit for comparable entries', () => {
	const { axes, units } = seriesUnits([line('First', 'cm'), line('Second', 'm')], { distance: 'logged' });
	expect(axes.y).toBe('cm');
	expect(units.get('Second')?.convert(1)).toBeCloseTo(100);
});

test('velocity preferences leave acceleration samples in their own units', () => {
	const { units } = seriesUnits(
		[line('SpeedMPS'), line('AccelMetersPerSec²'), line('FlywheelRadPerSec'), line('MaxAccelerationRadPerSec2')],
		{ linearVelocity: 'ft/s', angularVelocity: 'rpm' },
	);
	expect(units.get('SpeedMPS')?.convert(3.048)).toBeCloseTo(10);
	expect(units.get('FlywheelRadPerSec')?.convert(2 * Math.PI)).toBeCloseTo(60);
	expect(units.get('AccelMetersPerSec²')?.convert(3.048)).toBeCloseTo(3.048);
	expect(units.get('MaxAccelerationRadPerSec2')?.convert(2 * Math.PI)).toBeCloseTo(2 * Math.PI);
});

test('wrapping compares mixed angles in display units and leaves other lines alone', () => {
	const lines = [line('Measured', 'rot'), line('Target', 'rad'), line('Speed', 'rad/s'), line('Unknown')];
	expect(seriesUnits(lines, {}).units.get('Measured')!.convert(2)).toBeCloseTo(720);
	const { units } = seriesUnits(lines, { angularVelocity: 'logged' }, 'signed');
	expect(units.get('Measured')!.convert(-1.25)).toBeCloseTo(-90);
	expect(units.get('Target')!.convert(Math.PI)).toBeCloseTo(-180);
	expect(units.get('Speed')!.convert(400)).toBe(400);
	expect(units.get('Unknown')!.convert(400)).toBe(400);
	const positive = seriesUnits(lines, { angle: 'logged' }, 'positive').units;
	expect(positive.get('Target')!.convert(-Math.PI / 2)).toBeCloseTo(0.75);
	expect(positive.get('Measured')!.convert(-2)).toBe(0);
	const radians = seriesUnits(lines, { angle: 'rad' }, 'signed').units;
	expect(radians.get('Measured')!.convert(1.75)).toBeCloseTo(-Math.PI / 2);
});

test('measuring across a wrap uses the shortest signed difference without changing logged values', () => {
	const measured = line('Heading', 'deg');
	for (const [time, value] of [179, -179].entries()) {
		measured.entry.samples.push(time, value);
	}
	const range = { start: 0, end: 1 };
	const unit = (mode: string) => seriesUnits([measured], {}, mode).units.get(measured.id)!;
	expect(changeAcross(measured.entry, range, unit('signed'))).toBe('+2 deg');
	expect(changeAcross(measured.entry, range, unit('off'))).toBe('-358 deg');
});

import { expect, test } from 'vite-plus/test';
import { groupRecordings } from './groups.ts';
import { runMetadata } from './metadata.ts';

test('practice identity follows the robot clock even when local wall time repeats', () => {
	const a = 'WPILIB_20261101_083000.wpilog';
	const b = 'WPILIB_20261101_093000.wpilog.zst';
	const bus = 'rio_2026-11-01_09-30-03.hoot';
	const groups = groupRecordings([a, b, bus]);
	expect(groups.get(a)?.key).toBe('2026-11-01T08:30:00.000Z');
	expect(groups.get(b)?.key).toBe('2026-11-01T09:30:00.000Z');
	expect(groups.get(bus)).toEqual(groups.get(b));
});

test('a log outside a match can still identify the event', () => {
	expect(runMetadata({}, ['akit_27-03-13_23-12-04_caph.wpilog'])).toMatchObject({ event: 'CAPH', kind: 'other' });
});

import { describe, expect, test } from 'vite-plus/test';
import { entryValueAt, valueBetween } from '@/data/interpolate';
import { createSamples, type Samples, type Value } from '@/data/samples';
import { numberField, structField } from '@/data/struct-fields';

function samplesOf(...items: [number, Value][]): Samples {
	const samples = createSamples(typeof items[0]?.[1] === 'number' ? 'number' : 'struct');
	for (const [timestamp, value] of items) {
		samples.push(timestamp, value);
	}
	return samples;
}

/** A number in a struct or array by its dotted path, ex. `translation.x` or `0.speed` */
function numberAt(value: unknown, path: string): number {
	const keys = path.split('.');
	const last = keys.pop()!;
	return numberField(
		keys.reduce<unknown>(
			(parent, key) => (Array.isArray(parent) ? parent[Number(key)] : structField(parent, key)),
			value,
		),
		last,
	);
}

const radians = (angle: number) => (angle * Math.PI) / 180;
const degrees = (angle: number) => (angle * 180) / Math.PI;

const pose2d = (x: number, y: number, heading: number) => ({
	translation: { x, y },
	rotation: { value: radians(heading) },
});

function pose3d(x: number, yaw: number) {
	const half = radians(yaw) / 2;
	return { translation: { x, y: 0, z: 0.5 }, rotation: { q: { w: Math.cos(half), x: 0, y: 0, z: Math.sin(half) } } };
}

const module = (speed: number, angle: number) => ({ speed, angle: { value: radians(angle) } });

describe('valueBetween', () => {
	test('a Pose2d moves part of the way and turns the short way across ±180°', () => {
		// 20 ms apart, 10 cm and 20° from 170° to -170°
		const samples = samplesOf([1_000_000, pose2d(1, 2, 170)], [1_020_000, pose2d(1.1, 2, -170)]);

		const value = valueBetween(samples, 'struct:Pose2d', 1_005_000);

		expect(numberAt(value, 'translation.x')).toBeCloseTo(1.025);
		expect(numberAt(value, 'translation.y')).toBeCloseTo(2);
		expect(degrees(numberAt(value, 'rotation.value'))).toBeCloseTo(175);
		const later = valueBetween(samples, 'struct:Pose2d', 1_015_000);
		expect(degrees(numberAt(later, 'rotation.value'))).toBeCloseTo(-175);
	});

	test('a Pose3d slerps its rotation', () => {
		const samples = samplesOf([0, pose3d(0, 0)], [40_000, pose3d(0.1, 45)]);

		const value = valueBetween(samples, 'struct:Pose3d', 10_000);

		expect(numberAt(value, 'translation.x')).toBeCloseTo(0.025);
		expect(numberAt(value, 'translation.z')).toBeCloseTo(0.5);
		const yaw = 2 * Math.atan2(numberAt(value, 'rotation.q.z'), numberAt(value, 'rotation.q.w'));
		expect(degrees(yaw)).toBeCloseTo(11.25);
	});

	test('swerve module states turn and change speed item by item', () => {
		const samples = samplesOf([0, [module(1, 0), module(2, 10)]], [40_000, [module(3, 20), module(2, 10)]]);

		const value = valueBetween(samples, 'struct:SwerveModuleState[]', 30_000);

		expect(numberAt(value, '0.speed')).toBeCloseTo(2.5);
		expect(degrees(numberAt(value, '0.angle.value'))).toBeCloseTo(15);
		expect(numberAt(value, '1.speed')).toBeCloseTo(2);
	});

	test('numbers move part of the way, ex. a part axis', () => {
		const samples = samplesOf([0, 0.2], [20_000, 0.6]);

		expect(valueBetween(samples, 'double', 15_000)).toBeCloseTo(0.5);
		expect(valueBetween(samples, 'int64', 15_000)).toBe(0.2);
	});

	test('values at a sample, before the first, and after the last are exact', () => {
		const first = pose2d(1, 0, 0);
		const last = pose2d(1.1, 0, 0);
		const samples = samplesOf([10_000, first], [30_000, last]);

		expect(valueBetween(samples, 'struct:Pose2d', 5_000)).toBeUndefined();
		expect(valueBetween(samples, 'struct:Pose2d', 10_000)).toBe(first);
		expect(valueBetween(samples, 'struct:Pose2d', 30_000)).toBe(last);
		expect(valueBetween(samples, 'struct:Pose2d', 50_000)).toBe(last);
	});

	test.each([
		['samples far apart, ex. sparse vision estimates', 200_000, pose2d(0.1, 0, 0)],
		['a pose reset', 20_000, pose2d(8, 4, 0)],
		['a heading reset', 20_000, pose2d(0, 0, 180)],
	])('holds the earlier value across %s', (_, end, after) => {
		const before = pose2d(0, 0, 0);
		const samples = samplesOf([0, before], [end, after]);

		expect(valueBetween(samples, 'struct:Pose2d', end / 4)).toBe(before);
	});

	test('other types hold the earlier value', () => {
		const samples = samplesOf([0, { variant: 0 }], [20_000, { variant: 2 }]);

		expect(valueBetween(samples, 'struct:CameraHealth', 10_000)).toEqual({ variant: 0 });
	});

	test('arrays of different lengths hold the earlier value', () => {
		const samples = samplesOf(
			[0, [{ x: 0, y: 0 }]],
			[
				20_000,
				[
					{ x: 0, y: 0 },
					{ x: 0.1, y: 0.1 },
				],
			],
		);

		expect(valueBetween(samples, 'struct:Translation2d[]', 10_000)).toEqual([{ x: 0, y: 0 }]);
	});
});

test('entryValueAt only interpolates when asked to', () => {
	const entry = { type: 'struct:Translation2d', samples: samplesOf([0, { x: 0, y: 0 }], [20_000, { x: 0.1, y: 0 }]) };

	expect(numberAt(entryValueAt(entry, 5_000, false, 0), 'x')).toBe(0);
	expect(numberAt(entryValueAt(entry, 5_000, true, 0), 'x')).toBeCloseTo(0.025);
});

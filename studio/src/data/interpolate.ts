// Values between two samples, so poses move smoothly while the log plays instead of jumping from one sample to the next
import type { Entry } from '@/data/data-store';
import type { StructPayload } from 'wpilib-struct';
import type { Samples, Value } from '@/data/samples';
import { numberField, structField } from '@/data/struct-fields';

/** Samples further apart (µs) than five robot loops aren't interpolated between, ex. sparse vision estimates or a pause in logging */
const maxGap = 100_000;
/** Moving faster (m/s) than any robot can is a reset to a new pose, not motion */
const maxSpeed = 10;
/** Turning faster (rad/s) than any robot or module can, 6 turns a second, is a reset or a module flipping direction */
const maxTurnRate = 12 * Math.PI;

/** A value `fraction` of the way from `a` to `b`, which are `seconds` apart, or `undefined` if it changed too fast */
type Interpolate<T> = (a: unknown, b: unknown, fraction: number, seconds: number) => T | undefined;

const lerp = (a: number, b: number, fraction: number) => a + (b - a) * fraction;

/** The angle (rad) the same way around as `angle`, from -π to π */
const wrapped = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

const translation: Interpolate<StructPayload> = (a, b, fraction, seconds) => {
	const axes = structField(a, 'z') === undefined ? ['x', 'y'] : ['x', 'y', 'z'];
	const moves = axes.map((axis) => numberField(b, axis) - numberField(a, axis));
	if (Math.hypot(...moves) > maxSpeed * seconds) {
		return undefined;
	}
	return Object.fromEntries(axes.map((axis, index) => [axis, numberField(a, axis) + moves[index]! * fraction]));
};

/** Turns the shorter way around, ex. from 170° to -170° through 180° */
const rotation2d: Interpolate<StructPayload> = (a, b, fraction, seconds) => {
	const from = numberField(a, 'value');
	const turn = wrapped(numberField(b, 'value') - from);
	return Math.abs(turn) > maxTurnRate * seconds ? undefined : { value: wrapped(from + turn * fraction) };
};

/** Spherical interpolation of the rotations' quaternions, the shorter way around */
const rotation3d: Interpolate<StructPayload> = (a, b, fraction, seconds) => {
	const axes = ['w', 'x', 'y', 'z'] as const;
	const unit = (value: unknown) => {
		const q = structField(value, 'q');
		const parts = axes.map((axis) => numberField(q, axis));
		const length = Math.hypot(...parts) || 1;
		return parts.map((part) => part / length);
	};
	const from = unit(a);
	let to = unit(b);
	let cos = from.reduce((total, part, index) => total + part * to[index]!, 0);
	if (cos < 0) {
		to = to.map((part) => -part);
		cos = -cos;
	}
	const angle = Math.acos(Math.min(1, cos));
	// The quaternion turns half as far as the rotation
	if (2 * angle > maxTurnRate * seconds) {
		return undefined;
	}
	const sin = Math.sin(angle);
	const [fromWeight, toWeight] =
		sin < 1e-6 ? [1 - fraction, fraction] : [Math.sin((1 - fraction) * angle) / sin, Math.sin(fraction * angle) / sin];
	const q = Object.fromEntries(axes.map((axis, index) => [axis, from[index]! * fromWeight + to[index]! * toWeight]));
	return { q };
};

/** Interpolates each of a struct's fields with its own function, or `undefined` if any changed too fast */
function struct(fields: Readonly<Record<string, Interpolate<StructPayload | number>>>): Interpolate<StructPayload> {
	return (a, b, fraction, seconds) => {
		const result: StructPayload = {};
		for (const [name, interpolate] of Object.entries(fields)) {
			const value = interpolate(structField(a, name), structField(b, name), fraction, seconds);
			if (value === undefined) {
				return undefined;
			}
			result[name] = value;
		}
		return result;
	};
}

/** A number field, ex. a module's speed */
const number: Interpolate<number> = (a, b, fraction) =>
	typeof a === 'number' && typeof b === 'number' ? lerp(a, b, fraction) : undefined;

/** Structs that move continuously, by WPILib name */
const interpolators: Readonly<Partial<Record<string, Interpolate<StructPayload>>>> = {
	Translation2d: translation,
	Translation3d: translation,
	Rotation2d: rotation2d,
	Rotation3d: rotation3d,
	Pose2d: struct({ translation, rotation: rotation2d }),
	Pose3d: struct({ translation, rotation: rotation3d }),
	SwerveModuleState: struct({ speed: number, angle: rotation2d }),
	SwerveModuleVelocity: struct({ velocity: number, angle: rotation2d }),
	SwerveModulePosition: struct({ distance: number, angle: rotation2d }),
	ChassisSpeeds: struct({ vx: number, vy: number, omega: number }),
	ChassisVelocities: struct({ vx: number, vy: number, omega: number }),
};

/**
 * How to interpolate values of an entry `type`, ex. `struct:Pose2d` or `struct:SwerveModuleState[]`, if they move
 * continuously. Numbers are interpolated too, ex. a mechanism's position, so widgets only ask for numbers that are.
 */
function interpolatorFor(type: string): Interpolate<Value> | undefined {
	if (type === 'double' || type === 'float') {
		return number;
	}
	const match = /^struct:(\w+)(\[\])?$/u.exec(type);
	const item = match && interpolators[match[1]!];
	if (!item || match[2] === undefined) {
		return item ?? undefined;
	}
	// Arrays are interpolated item by item when they're the same length, ex. a robot's four swerve modules
	return (a, b, fraction, seconds) => {
		if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
			return undefined;
		}
		const items: StructPayload[] = [];
		for (const [index, value] of a.entries()) {
			const interpolated = item(value, b[index], fraction, seconds);
			if (interpolated === undefined) {
				return undefined;
			}
			items.push(interpolated);
		}
		return items;
	};
}

/**
 * The value of `samples` of an entry `type` at `time`. Numbers, poses, translations, rotations, and swerve values are
 * interpolated between the samples around `time`, unless they're far apart or the value jumps, ex. when odometry is
 * reset. Other values, and values that aren't interpolated, are the latest at or before `time`.
 */
export function valueBetween(samples: Samples, type: string, time: number): Value | undefined {
	const index = samples.indexAtOrBefore(time);
	const before = samples.value(index);
	const start = samples.timestamps[index];
	const end = samples.timestamps[index + 1];
	if (before === undefined || start === undefined || end === undefined || index + 1 >= samples.length) {
		return before;
	}
	const gap = end - start;
	const interpolate = gap > maxGap || time === start ? undefined : interpolatorFor(type);
	const after = interpolate && samples.value(index + 1);
	if (!interpolate || after === undefined) {
		return before;
	}
	return interpolate(before, after, (time - start) / gap, gap / 1_000_000) ?? before;
}

/**
 * The value of `entry` at `time`: between samples when `interpolate` is set, ex. while the log plays, see `valueBetween()`,
 * otherwise exactly the latest at or before `time`. Samples change in place, so React Compiler needs the data version to
 * read them again.
 */
export function entryValueAt(
	entry: Pick<Entry, 'samples' | 'type'>,
	time: number,
	interpolate: boolean,
	_dataVersion: number,
) {
	return interpolate ? valueBetween(entry.samples, entry.type, time) : entry.samples.valueAt(time);
}

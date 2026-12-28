import type { Entry } from '@/data/data-store';
import type { Value } from '@/data/samples';
import { numberField, structField } from '@/data/struct-fields';
import { inferAngleUnit, toRadians } from '@doglog/dashboards/data/units';
import { isSpeeds, type Role, swerveRole } from '@doglog/dashboards/widgets/swerve/roles';
import { readPose } from '@/widgets/field/data';
import type { WidgetBinding } from '@/widgets/widget-type';

/** A module's speed, `speed` in SwerveModuleState or `velocity` in SwerveModuleVelocity */
function moduleSpeed(module: unknown): number {
	const speed = structField(module, 'speed');
	return typeof speed === 'number' ? speed : numberField(module, 'velocity');
}

export type Module = { angle: number; speed: number };

export function readModules(value: Value | undefined, role: Role): Module[] {
	if (!Array.isArray(value)) {
		return [];
	}
	return value.map((module) => ({
		angle: numberField(structField(module, 'angle'), 'value'),
		speed: role === 'states' ? moduleSpeed(module) : 0,
	}));
}

/** Robot heading in radians, 0 when there's no heading value */
export function headingRadians(value: Value | undefined, entry: Entry | undefined): number {
	if (value === undefined || entry === undefined) {
		return 0;
	}
	if (typeof value === 'number') {
		return toRadians(value, inferAngleUnit(entry));
	}
	// Poses are headings too, ex. `/Drive/Pose` shown on a field
	return structField(value, 'rotation') === undefined ? numberField(value, 'value') : (readPose(value).heading ?? 0);
}

type HistoryMax = { scanned: number; speed: number; omega: number };

/** Fastest speeds in each entry's history, updated with only the samples added since the last read */
const historyMaxes = new WeakMap<Entry, HistoryMax>();

export function historyMax(entry: Entry, role: Role): HistoryMax {
	let max = historyMaxes.get(entry);
	if (!max) {
		max = { scanned: 0, speed: 0, omega: 0 };
		historyMaxes.set(entry, max);
	}

	const { samples } = entry;
	const { length } = samples;
	// Trimming live history removes the oldest samples, rescan what's left
	if (length < max.scanned) {
		max.scanned = 0;
	}
	for (let index = max.scanned; index < length; index++) {
		const value = samples.value(index);
		if (role === 'states' && Array.isArray(value)) {
			for (const module of value) {
				max.speed = Math.max(max.speed, Math.abs(moduleSpeed(module)));
			}
		} else if (isSpeeds(role)) {
			max.speed = Math.max(max.speed, Math.hypot(numberField(value, 'vx'), numberField(value, 'vy')));
			max.omega = Math.max(max.omega, Math.abs(numberField(value, 'omega')));
		}
	}
	max.scanned = length;
	return max;
}

/** Fastest speed in the history of every shown module state and chassis speeds entry, for the arrow scale */
// Live samples grow in place. Include their version so React Compiler invalidates the scale even with the same bindings.
export function maxBoundSpeed(bindings: readonly WidgetBinding[], _dataVersion: number): number {
	let maxSpeed = 0;
	for (const binding of bindings) {
		const role = swerveRole(binding);
		if (binding.entry && !binding.hidden && (role === 'states' || isSpeeds(role))) {
			maxSpeed = Math.max(maxSpeed, historyMax(binding.entry, role).speed);
		}
	}
	return maxSpeed;
}

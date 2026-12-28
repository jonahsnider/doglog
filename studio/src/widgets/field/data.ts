import type { Entry } from '@/data/data-store';
import { entryValueAt } from '@/data/interpolate';
import type { Value } from '@/data/samples';
import { numberField, quaternionYaw, structField } from '@/data/struct-fields';

/**
 * The value of a field binding's `entry` at `time`. While the log is `playing`, single poses, translations, and the
 * numbers and rotations that move parts move between samples, but arrays don't, since their items can change from one
 * sample to the next, ex. the tags a camera sees.
 */
export function fieldValueAt(entry: Entry, time: number, playing: boolean, dataVersion: number): Value | undefined {
	return entryValueAt(entry, time, playing && !entry.type.endsWith('[]'), dataVersion);
}

/** Field-relative position in meters, with `heading` in radians counterclockwise from +X, `undefined` for translations */
export type Pose = { x: number; y: number; heading: number | undefined };

/** Reads a Pose2d, Pose3d (its yaw), Translation2d, or Translation3d (ignoring Z) */
export function readPose(value: unknown): Pose {
	const translation = structField(value, 'translation') ?? value;
	const rotation = structField(value, 'rotation');
	const quaternion = structField(rotation, 'q');
	return {
		x: numberField(translation, 'x'),
		y: numberField(translation, 'y'),
		heading:
			rotation === undefined
				? undefined
				: quaternion === undefined
					? numberField(rotation, 'value')
					: quaternionYaw(quaternion),
	};
}

/** A Rectangle2d or Ellipse2d, with its half-widths along its own X and Y axes */
export type Shape = { kind: 'rectangle' | 'ellipse'; center: Pose; xRadius: number; yRadius: number };

export function readShape(value: unknown): Shape {
	const center = readPose(structField(value, 'center'));
	return structField(value, 'xWidth') === undefined
		? {
				kind: 'ellipse',
				center,
				xRadius: numberField(value, 'xSemiAxis'),
				yRadius: numberField(value, 'ySemiAxis'),
			}
		: {
				kind: 'rectangle',
				center,
				xRadius: numberField(value, 'xWidth') / 2,
				yRadius: numberField(value, 'yWidth') / 2,
			};
}

// The parts of each added robot and the entries that move them, which widgets list as bindings, see `configBindings()`
import * as z from 'zod';
import { transformAxes } from '@/three/project-schema';

/** A part and its entry, with the axis a number moves it on when it has one */
const partEntry = z.object({ name: z.string(), entry: z.string().optional(), axis: z.enum(transformAxes).optional() });

export type PartEntry = z.infer<typeof partEntry>;

export const robotPartsSchema = z.record(z.string(), z.array(partEntry));

/** Parts by robot name, in their config's order */
export type RobotParts = z.infer<typeof robotPartsSchema>;

let source: () => RobotParts = () => ({});

/**
 * Where the parts of the robots added on this device are kept, Studio sets it when it starts, see `syncRobotParts()`.
 * Without one, as in Cloud, there are no robots, so widgets list no parts.
 */
export function setRobotPartsSource(get: () => RobotParts): void {
	source = get;
}

/** The parts of the robots added on this device, see `setRobotPartsSource()` */
export function deviceRobotParts(): RobotParts {
	return source();
}

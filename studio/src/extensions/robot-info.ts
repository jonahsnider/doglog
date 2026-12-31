// How robots are sent to extensions, and read back in their frames by Studio's widgets, see the extensions spec
import { Matrix4 } from 'three';
import type { RobotConfig } from '@/three/robot-config';
import type { RobotInfo } from '../../../packages/extension-sdk/src/robots';

type Description = Omit<RobotInfo, 'name' | 'revision' | 'isDefault' | 'error'>;

/** A robot's config without where its files are */
export function describeRobot({ body, parts, devices, dimensions }: RobotConfig): Description {
	return {
		dimensions,
		hasModel: body !== undefined,
		mount: (body?.transform ?? new Matrix4()).toArray(),
		devices,
		parts: parts.map(({ name, entry, parent, origin, motion, source }) => ({
			name,
			entry,
			parent: parent === undefined ? undefined : parts[parent]!.name,
			origin: origin.toArray(),
			motion,
			nodes: 'nodes' in source ? source.nodes : undefined,
			exclude: 'nodes' in source ? source.exclude : undefined,
		})),
	};
}

/**
 * Stands in for the path of a robot's model, or of a part's own, and is shown in messages. No part's is the same as the
 * robot's, whatever their names are.
 */
export const modelLabel = (robot: string, part?: string): string =>
	part === undefined ? `${robot}'s model` : `${robot}'s model for ${part}`;

/** The config `describeRobot()` described, with each model's file from `modelLabel()` */
export function describedConfig(robot: Pick<RobotInfo, 'name'> & Description): RobotConfig {
	const mount = new Matrix4().fromArray([...robot.mount]);
	return {
		name: robot.name,
		body: robot.hasModel ? { file: modelLabel(robot.name), transform: mount } : undefined,
		devices: robot.devices,
		dimensions: robot.dimensions,
		parts: robot.parts.map((part) => {
			const origin = new Matrix4().fromArray([...part.origin]);
			const { motion } = part;
			return {
				name: part.name,
				entry: part.entry,
				parent: part.parent === undefined ? undefined : robot.parts.findIndex(({ name }) => name === part.parent),
				source: part.nodes
					? { nodes: part.nodes, exclude: part.exclude ?? [] }
					: { file: modelLabel(robot.name, part.name) },
				origin,
				zero: origin.clone().invert().multiply(mount),
				motion: motion.axis === undefined ? { ...motion, axis: undefined } : motion,
			};
		}),
	};
}

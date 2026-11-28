import * as stylex from '@stylexjs/stylex';
import type { ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import type { Entry } from '@/data/data-store';
import { poseMatrix } from '@/three/poses';
import type { Matrix4 } from 'three';
import { type LoadedRobot, useLoadedRobot } from '@/three/robot-loading';
import { RobotModel } from '@/three/robot-model';
import { allowProjectAccess, useRobotDimensions, useRobotProject } from '@/three/robot-projects';
import { SwerveDrivebase } from '@/three/swerve-drivebase';
import { useCursorTime } from '@/timeline/timeline';
import { defaultRobot } from '@/widgets/robot/robot-option';

const styles = stylex.create({
	message: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
});

/** Each part's pose at `time`, from its entry in `partEntries`, or the `parts` entry's pose at its index */
function partPoses(
	robot: LoadedRobot,
	parts: Entry | undefined,
	partEntries: ReadonlyMap<string, Entry>,
	time: number | undefined,
): (Matrix4 | undefined)[] {
	const valueAt = (entry: Entry | undefined) => (entry && time !== undefined ? entry.samples.valueAt(time) : undefined);
	const array = valueAt(parts);
	return robot.config.parts.map((part, index) => {
		const value = valueAt(partEntries.get(part.name)) ?? (Array.isArray(array) ? array[index] : undefined);
		return value === undefined ? undefined : poseMatrix(value);
	});
}

/** A note listing a robot's warnings, ex. a part's node that isn't in its model */
function warningsNote(warnings: readonly string[]): ReactNode {
	if (warnings.length === 0) {
		return undefined;
	}
	return (
		<span title={warnings.join('\n')} {...stylex.props(styles.message)}>
			{warnings.length === 1 ? warnings[0] : `${warnings[0]}, and ${warnings.length - 1} more`}
		</span>
	);
}

/**
 * The robot the Robot option picked, with each part placed at the cursor by its entry in `partEntries`, by part name,
 * or by the `parts` entry's pose at its index. When it can't be drawn, the swerve drivebase is drawn instead, with a
 * note saying why.
 */
export function usePickedRobot(
	name: string,
	parts: Entry | undefined,
	partEntries: ReadonlyMap<string, Entry>,
): { robot: ReactNode; note: ReactNode; loading?: true } {
	const time = useCursorTime();
	const project = useRobotProject(name === defaultRobot ? '' : name);
	const { state, retry } = useLoadedRobot(name === defaultRobot ? undefined : (project ?? undefined));
	const poses = state?.status === 'loaded' && state.robot ? partPoses(state.robot, parts, partEntries, time) : [];
	const dimensions = useRobotDimensions(name);
	const drivebase = <SwerveDrivebase dimensions={dimensions} />;

	if (name === defaultRobot) {
		return { robot: drivebase, note: undefined };
	}
	if (project === null) {
		return { robot: drivebase, note: `${name} isn't added on this device` };
	}
	if (state?.status === 'loaded') {
		return {
			robot: state.robot ? <RobotModel robot={state.robot} poses={poses} /> : drivebase,
			note: warningsNote(state.robot?.warnings ?? []),
		};
	}
	if (state?.status === 'error') {
		return {
			robot: drivebase,
			note: (
				<>
					<span {...stylex.props(styles.message)}>{state.message}</span>
					{state.needsAccess && project && (
						<Button
							label="Allow access"
							size="sm"
							onClick={() => {
								void allowProjectAccess(project).then((allowed) => {
									if (allowed) {
										retry();
									}
									return undefined;
								});
							}}
						/>
					)}
				</>
			),
		};
	}
	return { robot: null, note: `Loading ${name}…`, loading: true };
}

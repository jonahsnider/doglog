import * as stylex from '@stylexjs/stylex';
import type { ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { type Entry, useDataVersion } from '@/data/data-store';
import { entryValueAt } from '@/data/interpolate';
import { useLoadedRobot } from '@/three/robot-loading';
import { partPoses } from '@/three/robot-config';
import { RobotModel } from '@/three/robot-model';
import { allowProjectAccess, useRobotDimensions, useRobotProject } from '@/three/robot-projects';
import { SwerveDrivebase } from '@/three/swerve-drivebase';
import { useCursorTime } from '@/timeline/timeline';
import { defaultRobot } from '@/widgets/robot/robot-option';

const styles = stylex.create({
	message: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
});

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
	const dataVersion = useDataVersion();
	const project = useRobotProject(name === defaultRobot ? '' : name);
	const { state, retry } = useLoadedRobot(name === defaultRobot ? undefined : (project ?? undefined));
	const valueAt = (entry: Entry | undefined) =>
		entry && time !== undefined ? entryValueAt(entry, time, false, dataVersion) : undefined;
	const poses =
		state?.status === 'loaded' && state.robot
			? partPoses(state.robot.config.parts, valueAt(parts), (part) => {
					const entry = partEntries.get(part);
					return entry && { value: valueAt(entry), entry };
				})
			: [];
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

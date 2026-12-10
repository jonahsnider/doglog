// Moves the Robot editor's parts through their limits while the preview plays, without drawing the page again
import { useFrame, useThree } from '@react-three/fiber';
import { useSelector } from '@tanstack/react-store';
import { type RefObject, useEffect, useRef } from 'react';
import type { Group, Matrix4 } from 'three';
import { playingAtom } from '@/robot-editor/editor-state';
import { sweptPoses } from '@/robot-editor/motion';
import { namedParts, type RobotJson } from '@doglog/dashboards/three/project-schema';
import { placeRobotParts, robotParts } from '@/three/robot-config';

/** `groups` are each part's group, which are put back on their `placements` when the preview stops */
export function MotionPreview({
	robot,
	mount,
	groups,
	placements,
}: {
	robot: RobotJson;
	mount: Matrix4;
	groups: RefObject<(Group | null)[]>;
	placements: readonly Matrix4[];
}) {
	const playing = useSelector(playingAtom);
	const invalidate = useThree((state) => state.invalidate);
	/** When it started playing, in milliseconds */
	const started = useRef(0);
	useEffect(() => {
		if (playing) {
			started.current = performance.now();
			// The scene draws on demand, so the first frame is asked for
			invalidate();
			return undefined;
		}
		for (const [index, group] of groups.current.entries()) {
			const placement = placements[index];
			if (group && placement) {
				group.matrix.copy(placement);
				group.matrixWorldNeedsUpdate = true;
			}
		}
		invalidate();
		return undefined;
	}, [playing, groups, placements, invalidate]);
	useFrame(() => {
		if (!playing) {
			return;
		}
		const parts = robotParts(namedParts(robot.parts), mount);
		const placed = placeRobotParts(parts, sweptPoses(robot, (performance.now() - started.current) / 1000));
		for (const [index, group] of groups.current.entries()) {
			if (group && placed[index]) {
				group.matrix.copy(placed[index]);
				group.matrixWorldNeedsUpdate = true;
			}
		}
		invalidate();
	});
	return null;
}

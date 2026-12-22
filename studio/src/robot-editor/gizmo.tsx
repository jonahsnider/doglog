// The Robot editor's gizmo, which moves and rotates the robot's model on its mount, or the selected part's pivot
import { TransformControls } from '@react-three/drei';
import { useSelector } from '@tanstack/react-store';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { type Matrix4, Object3D } from 'three';
import { type Claims, selectedPart } from '@/robot-editor/editor-model';
import { amendRobot, editRobot, selectionAtom, toolAtom } from '@/robot-editor/editor-state';
import { styleGizmo } from '@/robot-editor/gizmo-style';
import { transformOf } from '@/robot-editor/orient';
import { updatePart } from '@/robot-editor/part-edits';
import { namedParts, type RobotJson } from '@doglog/dashboards/three/project-schema';
import { type Transform, transformMatrix } from '@/three/poses';

function place(target: Object3D, transform: Transform | undefined): void {
	transformMatrix(transform).decompose(target.position, target.quaternion, target.scale);
}

/**
 * The selected part's pivot, or with no part selected, the robot's origin, which the model turns and moves about. A
 * drag is one step to undo.
 */
export function EditorGizmo({
	robot,
	claims,
	pressedRef,
}: {
	robot: RobotJson;
	claims: Claims;
	/** Set when the gizmo's handles are pressed, so the click doesn't also pick nodes */
	pressedRef: RefObject<boolean>;
}) {
	const tool = useSelector(toolAtom);
	const selection = useSelector(selectionAtom);
	const index = selectedPart(robot, claims, selection);
	const part = index === undefined ? undefined : namedParts(robot.parts)[index];
	const [target] = useState(() => new Object3D());
	/** The mount when the drag started, and whether it moved yet, `undefined` while not dragging */
	const drag = useRef<{ mount: Matrix4; moved: boolean }>(undefined);
	const origin = part?.origin;
	useEffect(() => {
		if (drag.current === undefined) {
			place(target, origin);
		}
	}, [target, origin]);

	// Only shown while moving or rotating, so dragging otherwise orbits
	if (tool !== 'translate' && tool !== 'rotate') {
		return null;
	}
	return (
		<>
			<primitive object={target} />
			<TransformControls
				ref={styleGizmo}
				object={target}
				mode={tool}
				size={0.8}
				onMouseDown={() => {
					pressedRef.current = true;
					drag.current = { mount: transformMatrix(robot.mount), moved: false };
				}}
				onObjectChange={() => {
					if (drag.current === undefined) {
						return;
					}
					target.updateMatrix();
					const step = drag.current.moved ? amendRobot : editRobot;
					drag.current.moved = true;
					if (part) {
						step((json) =>
							updatePart(json, part.name, (edited) => ({ ...edited, origin: transformOf(target.matrix) })),
						);
					} else {
						const mount = transformOf(target.matrix.clone().multiply(drag.current.mount));
						step((json) => ({ ...json, mount }));
					}
				}}
				onMouseUp={() => {
					drag.current = undefined;
					// Back on the pivot as it's saved, rounded, or on the robot's origin
					place(target, origin);
				}}
			/>
		</>
	);
}

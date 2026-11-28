// Tools over the Robot editor's 3D view: moving the model onto the robot's origin and the floor, what the gizmo does,
// and snapping the selected part's pivot to a point
import { Button } from '@astryxdesign/core/Button';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { colorVars, radiusVars, spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useSelector } from '@tanstack/react-store';
import { type Claims, type EditorModel, selectedPart } from '@/robot-editor/editor-model';
import { editRobot, gizmoModeAtom, selectionAtom, snapAtom } from '@/robot-editor/editor-state';
import { placedMeshBounds, recenter } from '@/robot-editor/orient';
import type { RobotJson } from '@/three/project-schema';

const styles = stylex.create({
	toolbar: {
		position: 'absolute',
		insetInlineStart: spacingVars['--spacing-2'],
		insetInlineEnd: spacingVars['--spacing-2'],
		bottom: spacingVars['--spacing-2'],
		display: 'flex',
		flexWrap: 'wrap',
		alignItems: 'center',
		gap: spacingVars['--spacing-1'],
		pointerEvents: 'none',
	},
	tool: { pointerEvents: 'auto' },
	hint: {
		paddingBlock: spacingVars['--spacing-1'],
		paddingInline: spacingVars['--spacing-2'],
		borderRadius: radiusVars['--radius-element'],
		backgroundColor: colorVars['--color-background-muted'],
		fontSize: typeScaleVars['--text-supporting-size'],
	},
});

export function StageToolbar({ model, robot, claims }: { model: EditorModel; robot: RobotJson; claims: Claims }) {
	const selection = useSelector(selectionAtom);
	const mode = useSelector(gizmoModeAtom);
	const snapping = useSelector(snapAtom);
	const index = selectedPart(robot, claims, selection);
	const part = index === undefined ? undefined : robot.parts?.[index]?.name;
	const move = (on: 'drivebase' | 'bounds' | 'floor', selected?: readonly number[]) =>
		editRobot((json) => ({ ...json, mount: recenter(json.mount, placedMeshBounds(model, json.mount, selected), on) }));
	return (
		<div {...stylex.props(styles.toolbar)}>
			<SegmentedControl
				label="Gizmo"
				size="sm"
				value={mode}
				onChange={(value) => gizmoModeAtom.set(value === 'rotate' ? 'rotate' : 'translate')}
				xstyle={styles.tool}
			>
				<SegmentedControlItem value="translate" label="Move" />
				<SegmentedControlItem value="rotate" label="Rotate" />
			</SegmentedControl>
			<Button
				label="Center drivebase"
				size="sm"
				tooltip="Center the model on the wheels touching the floor, and set it on the floor"
				onClick={() => move('drivebase')}
				xstyle={styles.tool}
			/>
			<Button
				label="Center selected"
				size="sm"
				isDisabled={selection.nodes.length === 0}
				tooltip="Center the selected nodes on the robot's origin, front to back and side to side"
				onClick={() => move('bounds', selection.nodes)}
				xstyle={styles.tool}
			/>
			<Button
				label="Set on floor"
				size="sm"
				tooltip="Move the model's lowest point to the floor"
				onClick={() => move('floor')}
				xstyle={styles.tool}
			/>
			{part !== undefined && (
				<Button
					label={snapping === part ? 'Cancel snap' : 'Snap to point'}
					size="sm"
					variant={snapping === part ? 'primary' : undefined}
					tooltip={`Move ${part}'s pivot to the next point you click on the robot`}
					onClick={() => snapAtom.set(snapping === part ? undefined : part)}
					xstyle={styles.tool}
				/>
			)}
			{snapping !== undefined && (
				<span {...stylex.props(styles.hint)}>Click the robot where {snapping}&apos;s pivot goes</span>
			)}
		</div>
	);
}

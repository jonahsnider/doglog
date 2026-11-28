// Tools over the Robot editor's 3D view: moving the model onto the robot's origin and the floor
import { Button } from '@astryxdesign/core/Button';
import { spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useSelector } from '@tanstack/react-store';
import type { EditorModel } from '@/robot-editor/editor-model';
import { editRobot, selectionAtom } from '@/robot-editor/editor-state';
import { placedMeshBounds, recenter } from '@/robot-editor/orient';

const styles = stylex.create({
	toolbar: {
		position: 'absolute',
		insetInlineStart: spacingVars['--spacing-2'],
		bottom: spacingVars['--spacing-2'],
		display: 'flex',
		flexWrap: 'wrap',
		gap: spacingVars['--spacing-1'],
	},
});

export function StageToolbar({ model }: { model: EditorModel }) {
	const { nodes } = useSelector(selectionAtom);
	const move = (on: 'drivebase' | 'bounds' | 'floor', selected?: readonly number[]) =>
		editRobot((json) => ({ ...json, mount: recenter(json.mount, placedMeshBounds(model, json.mount, selected), on) }));
	return (
		<div {...stylex.props(styles.toolbar)}>
			<Button
				label="Center drivebase"
				size="sm"
				tooltip="Center the model on the wheels touching the floor, and set it on the floor"
				onClick={() => move('drivebase')}
			/>
			<Button
				label="Center selected"
				size="sm"
				isDisabled={nodes.length === 0}
				tooltip="Center the selected nodes on the robot's origin, front to back and side to side"
				onClick={() => move('bounds', nodes)}
			/>
			<Button
				label="Set on floor"
				size="sm"
				tooltip="Move the model's lowest point to the floor"
				onClick={() => move('floor')}
			/>
		</div>
	);
}

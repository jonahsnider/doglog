// The Robot editor's inspector section for a robot's model and how it's placed on the robot
import { Selector } from '@astryxdesign/core/Selector';
import type { EditorModel } from '@/robot-editor/editor-model';
import { changeModel, editRobot } from '@/robot-editor/editor-state';
import {
	ActionButton,
	FieldPair,
	InspectorNote,
	InspectorSection,
	TransformFields,
} from '@/robot-editor/inspector-fields';
import {
	type Axis,
	axes,
	frontChoices,
	guessMount,
	guessUp,
	orientationOf,
	placedMeshBounds,
	recenter,
} from '@/robot-editor/orient';
import { placedOn } from '@/robot-editor/robot-measures';
import type { RobotJson } from '@doglog/dashboards/three/project-schema';

const axisLabel = (axis: Axis) => `${axis[0]}${axis[1]!.toUpperCase()}`;

export function MountSection({
	model,
	robot,
	isNew,
	models,
}: {
	model: EditorModel | undefined;
	robot: RobotJson;
	/** Added since the editor opened, so its guessed mount needs checking */
	isNew: boolean;
	/** The project's models, `undefined` while they're listed */
	models: readonly string[] | undefined;
}) {
	const current = orientationOf(robot.mount);
	const shortest = model && guessUp(model);
	const placed = model && placedOn(model, robot.mount);
	const orient = (up: Axis, front: Axis) => {
		if (model) {
			editRobot((json) => ({ ...json, mount: guessMount(model, up, front) }));
		}
	};
	const move = (on: 'drivebase' | 'floor') => {
		if (model) {
			editRobot((json) => ({ ...json, mount: recenter(json.mount, placedMeshBounds(model, json.mount), on) }));
		}
	};
	return (
		<>
			<InspectorSection title="Model">
				<Selector
					label="Model"
					isLabelHidden
					size="sm"
					hasSearch
					placeholder="None, the swerve drivebase is drawn"
					value={robot.model}
					options={[...new Set([...(models ?? []), ...(robot.model === undefined ? [] : [robot.model])])]}
					onChange={(file) => {
						if (file !== null && file !== robot.model) {
							changeModel(file);
						}
					}}
				/>
			</InspectorSection>
			<InspectorSection title="Mount">
				<InspectorNote>
					{isNew
						? "Check which way is the model's up and the robot's front. The drivebase is centered on the wheels touching the floor."
						: "Moves the model from the CAD's coordinates to the robot's."}
				</InspectorNote>
				<FieldPair>
					<Selector
						label="Up"
						size="sm"
						isDisabled={model === undefined}
						placeholder="Custom"
						value={current?.up}
						options={axes.map((axis) => ({
							value: axis,
							label: axisLabel(axis),
							description: axis === shortest ? 'Shortest' : undefined,
						}))}
						onChange={(value) => {
							const up = axes.find((axis) => axis === value);
							if (up !== undefined) {
								const choices = frontChoices(up);
								orient(up, current && choices.includes(current.front) ? current.front : choices[0]!);
							}
						}}
					/>
					<Selector
						label="Front"
						size="sm"
						isDisabled={model === undefined || current === undefined}
						placeholder="Custom"
						value={current?.front}
						options={(current ? frontChoices(current.up) : []).map((axis) => ({ value: axis, label: axisLabel(axis) }))}
						onChange={(value) => {
							const front = axes.find((axis) => axis === value);
							if (current && front !== undefined) {
								orient(current.up, front);
							}
						}}
					/>
				</FieldPair>
				<FieldPair fitted>
					<ActionButton
						label="Center drivebase"
						done={placed?.drivebase === true}
						isDisabled={model === undefined}
						tooltip="Center the model on the wheels touching the floor, and set it on the floor"
						onClick={() => move('drivebase')}
					/>
					<ActionButton
						label="Set on floor"
						done={placed?.floor === true}
						isDisabled={model === undefined}
						tooltip="Move the model's lowest point to the floor"
						onClick={() => move('floor')}
					/>
				</FieldPair>
				<TransformFields value={robot.mount} onChange={(mount) => editRobot((json) => ({ ...json, mount }))} />
			</InspectorSection>
		</>
	);
}

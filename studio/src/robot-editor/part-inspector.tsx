// The Robot editor's inspector for a part, and for nodes that aren't one, which can be made into one
import { Button } from '@astryxdesign/core/Button';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { Selector } from '@astryxdesign/core/Selector';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useSelector } from '@tanstack/react-store';
import { useEffect, useRef, useState } from 'react';
import type { Matrix4 } from 'three';
import type { Claims, EditorModel } from '@/robot-editor/editor-model';
import { editRobot, namePartAtom, selectionAtom, snapAtom } from '@/robot-editor/editor-state';
import {
	CommitTextInput,
	FieldPair,
	InspectorNote,
	InspectorSection,
	TransformFields,
} from '@/robot-editor/inspector-fields';
import { isEnterKey } from '@/lib/keyboard';
import { EntryField } from '@/robot-editor/entry-field';
import { LimitsSection } from '@/robot-editor/limits-section';
import { movesPart } from '@/robot-editor/motion';
import { MotionSection } from '@/robot-editor/motion-section';
import { PartNodes } from '@/robot-editor/part-nodes';
import {
	centerOf,
	addToPart,
	claimProblem,
	exclusionOf,
	makePart,
	newPartParent,
	resetPart,
	setExcluded,
} from '@/robot-editor/node-actions';
import { deletePart, parentChoices, renamePart, updatePart } from '@/robot-editor/part-edits';
import { namedParts, type PartJson, type RobotJson } from '@doglog/dashboards/three/project-schema';

function partNameError(robot: RobotJson, name: string, current?: string): string | undefined {
	if (name.trim() === '') {
		return 'Needs a name';
	}
	return name !== current && Object.hasOwn(robot.parts ?? {}, name) ? 'Another part has this name' : undefined;
}

export function PartInspector({
	model,
	claims,
	robot,
	index,
	selection,
	mount,
}: {
	model: EditorModel | undefined;
	claims: Claims | undefined;
	robot: RobotJson;
	index: number;
	/** The selected nodes, which can be some of the part's */
	selection: readonly number[];
	mount: Matrix4;
}) {
	const part = namedParts(robot.parts)[index]!;
	const { name } = part;
	const claimed = claims?.claimed[index] ?? [];
	const missing = claims?.missing[index] ?? [];
	const update = (change: (json: PartJson) => PartJson) => editRobot((json) => updatePart(json, name, change));
	const snapping = useSelector(snapAtom);
	return (
		<>
			<InspectorSection
				title="Part"
				actions={
					<MoreMenu
						label="Part actions"
						size="sm"
						alignment="end"
						items={[
							{
								label: 'Reset to defaults',
								description: "Its pivot, limits, and what it's attached to, as when it was made",
								isDisabled: !model || !claims || claimed.length === 0,
								onClick: () => model && claims && resetPart(model, claims, robot, name, claimed, mount),
							},
							{ type: 'divider' },
							{
								label: 'Delete part',
								variant: 'destructive',
								onClick: () => {
									editRobot((json) => deletePart(json, name));
									selectionAtom.set({ nodes: [], part: undefined });
								},
							},
						]}
					/>
				}
			>
				<CommitTextInput
					label="Name"
					value={name}
					validate={(text) => partNameError(robot, text, name)}
					onCommit={(text) => {
						editRobot((json) => renamePart(json, name, text));
						selectionAtom.set({ nodes: selection, part: text });
					}}
				/>
				<EntryField
					value={part.entry}
					accepts={(entry) => movesPart(part, entry)}
					onChange={(entry) => update((json) => ({ ...json, entry }))}
				/>
				<Selector
					label="Attached to"
					size="sm"
					hasClear
					placeholder="The robot"
					value={part.parent ?? null}
					options={parentChoices(robot, name)}
					onChange={(parent) => update((json) => ({ ...json, parent: parent ?? undefined }))}
				/>
			</InspectorSection>
			<MotionSection part={part} onChange={update} />
			<InspectorSection title="Pivot">
				<TransformFields value={part.origin} onChange={(origin) => update((json) => ({ ...json, origin }))} />
				<FieldPair>
					<Button
						label="Center on part"
						size="sm"
						tooltip={`Move ${name}'s pivot to the center of its nodes`}
						isDisabled={!model || claimed.length === 0}
						onClick={() => {
							const origin = model && centerOf(model, claimed, mount);
							update((json) => ({ ...json, origin: { ...json.origin, ...origin } }));
						}}
					/>
					<Button
						label={snapping === name ? 'Cancel' : 'Snap to point'}
						size="sm"
						variant={snapping === name ? 'primary' : undefined}
						tooltip={`Move ${name}'s pivot to the next point you click on the robot`}
						onClick={() => snapAtom.set(snapping === name ? undefined : name)}
					/>
				</FieldPair>
			</InspectorSection>
			<LimitsSection parts={robot.parts} part={part} onChange={update} />
			<PartNodes
				model={model}
				part={part}
				claimed={claimed}
				excluded={claims?.excluded[index] ?? []}
				missing={missing}
				selection={selection}
			/>
		</>
	);
}

export function NodesInspector({
	model,
	claims,
	robot,
	nodes,
	mount,
}: {
	model: EditorModel;
	claims: Claims;
	robot: RobotJson;
	nodes: readonly number[];
	mount: Matrix4;
}) {
	const [name, setName] = useState('');
	const partName = name.trim();
	const problem = claimProblem(model, claims, robot, nodes);
	const nameError = partNameError(robot, partName);
	const nameInput = useRef<HTMLInputElement>(null);
	const nameRequested = useSelector(namePartAtom);
	useEffect(() => {
		if (nameRequested) {
			nameInput.current?.focus();
			namePartAtom.set(false);
		}
	}, [nameRequested]);
	const parent = newPartParent(model, claims, robot, nodes);
	const label = nodes.length === 1 ? model.nodes[nodes[0]!]!.name : `${nodes.length} nodes`;
	const them = nodes.length === 1 ? 'it' : 'them';
	const note =
		problem ??
		`Make ${them} a part to move ${them} by an entry${parent === undefined ? '' : `, attached to ${parent}`}.`;
	return (
		<>
			<InspectorSection title={label}>
				<InspectorNote>{note}</InspectorNote>
				<TextInput
					ref={nameInput}
					label="Part name"
					size="sm"
					width="100%"
					value={name}
					placeholder="Arm"
					status={name === '' || nameError === undefined ? undefined : { type: 'error', message: nameError }}
					onChange={setName}
					onKeyDown={(event) => {
						if (isEnterKey(event) && problem === undefined && nameError === undefined) {
							makePart(model, claims, robot, nodes, mount, partName);
							setName('');
						}
					}}
				/>
				<Button
					label="Make part"
					size="sm"
					variant="primary"
					isDisabled={problem !== undefined || nameError !== undefined}
					onClick={() => {
						makePart(model, claims, robot, nodes, mount, partName);
						setName('');
					}}
				/>
			</InspectorSection>
			<Exclusion model={model} claims={claims} robot={robot} nodes={nodes} />
			<AddToPart model={model} robot={robot} nodes={nodes} disabled={problem !== undefined} />
		</>
	);
}

/** Exclude nodes moving with a part from it, or include ones it excludes back in it */
function Exclusion({
	model,
	claims,
	robot,
	nodes,
}: {
	model: EditorModel;
	claims: Claims;
	robot: RobotJson;
	nodes: readonly number[];
}) {
	const exclusion = exclusionOf(claims, nodes);
	const part = exclusion && namedParts(robot.parts)[exclusion.part]?.name;
	if (exclusion === undefined || part === undefined) {
		return undefined;
	}
	const them = nodes.length === 1 ? 'it' : 'them';
	return (
		<InspectorSection title={exclusion.excluded ? `Excluded from ${part}` : `Moves with ${part}`}>
			<InspectorNote>
				{exclusion.excluded
					? `${part} leaves ${them} to what it's attached to, or the robot.`
					: `${part} moves ${them} since ${them === 'it' ? "it's" : "they're"} inside its nodes. Exclude ${them} to leave ${them} to what ${part} is attached to, or the robot.`}
			</InspectorNote>
			<Button
				label={exclusion.excluded ? `Include in ${part}` : `Exclude from ${part}`}
				size="sm"
				onClick={() => setExcluded(model, part, nodes, !exclusion.excluded)}
			/>
		</InspectorSection>
	);
}

/** Add selected nodes to a part that already has nodes */
function AddToPart({
	model,
	robot,
	nodes,
	disabled,
}: {
	model: EditorModel;
	robot: RobotJson;
	nodes: readonly number[];
	disabled: boolean;
}) {
	const parts = namedParts(robot.parts).filter((part) => part.nodes !== undefined);
	return (
		parts.length > 0 && (
			<InspectorSection title="Add to a part">
				<Selector
					label="Part"
					size="sm"
					isLabelHidden
					placeholder="Add to part…"
					isDisabled={disabled}
					options={parts.map((part) => part.name)}
					onChange={(to) => {
						if (to !== null) {
							addToPart(model, to, nodes);
						}
					}}
				/>
			</InspectorSection>
		)
	);
}

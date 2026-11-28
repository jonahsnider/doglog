// The Robot editor's inspector for a part, and for nodes that aren't one, which can be made into one
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useSelector } from '@tanstack/react-store';
import { useState } from 'react';
import { type Matrix4, Vector3 } from 'three';
import { boundsOf, type Claims, type EditorModel, referenceOf } from '@/robot-editor/editor-model';
import { editRobot, selectionAtom, snapAtom } from '@/robot-editor/editor-state';
import {
	CommitTextInput,
	FieldPair,
	InspectorNote,
	InspectorSection,
	TransformFields,
} from '@/robot-editor/inspector-fields';
import { EntryField } from '@/robot-editor/entry-field';
import { LimitsSection } from '@/robot-editor/limits-section';
import {
	addPart,
	deletePart,
	newPartName,
	parentChoices,
	renamePart,
	round,
	setPartNodes,
	updatePart,
} from '@/robot-editor/part-edits';
import type { NodeReference, PartJson, RobotJson } from '@/three/project-schema';

/** The center of nodes' bounds in robot coordinates, a new part's pivot */
function centerOf(model: EditorModel, nodes: readonly number[], mount: Matrix4) {
	const center = boundsOf(model, nodes, mount)?.getCenter(new Vector3());
	return center && { x: round(center.x), y: round(center.y), z: round(center.z) };
}

function partNameError(robot: RobotJson, name: string, current?: string): string | undefined {
	if (name.trim() === '') {
		return 'Needs a name';
	}
	return name !== current && robot.parts?.some((part) => part.name === name) === true
		? 'Another part has this name'
		: undefined;
}

/** The nodes a part moves, with buttons to remove ones that are selected or missing from the model */
function PartNodes({
	model,
	part,
	claimed,
	missing,
	selection,
}: {
	model: EditorModel | undefined;
	part: PartJson;
	claimed: readonly number[];
	missing: readonly NodeReference[];
	selection: readonly number[];
}) {
	const { name } = part;
	const claimedSet = new Set(claimed);
	const removable = new Set(selection.filter((node) => claimedSet.has(node)));
	const one = missing.length === 1;
	const summary = `${claimed.length === 1 ? 'Moves 1 node' : `Moves ${claimed.length} nodes`} and everything inside them.`;
	return (
		<InspectorSection title="Nodes">
			<InspectorNote>{summary}</InspectorNote>
			{missing.length > 0 && (
				<>
					<InspectorNote>
						{missing.map((reference) => reference.path.at(-1)).join(', ')} {one ? "isn't" : "aren't"} in the model
						anymore. Remove {one ? 'it' : 'them'}, then select the nodes to move and add them to {name}.
					</InspectorNote>
					<Button
						label={one ? 'Remove missing node' : 'Remove missing nodes'}
						size="sm"
						onClick={() => {
							const gone = new Set(missing);
							editRobot((json) =>
								setPartNodes(
									json,
									name,
									(part.nodes ?? []).filter((reference) => !gone.has(reference)),
								),
							);
						}}
					/>
				</>
			)}
			{model && removable.size > 0 && removable.size < claimed.length && (
				<Button
					label={`Remove ${removable.size} selected ${removable.size === 1 ? 'node' : 'nodes'}`}
					size="sm"
					onClick={() => {
						const left = claimed.filter((node) => !removable.has(node));
						editRobot((json) =>
							setPartNodes(json, name, [...left.map((node) => referenceOf(model.nodes[node]!)), ...missing]),
						);
						selectionAtom.set({ nodes: left, part: name });
					}}
				/>
			)}
		</InspectorSection>
	);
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
	const part = robot.parts![index]!;
	const { name } = part;
	const claimed = claims?.claimed[index] ?? [];
	const missing = claims?.missing[index] ?? [];
	const update = (change: (json: typeof part) => typeof part) => editRobot((json) => updatePart(json, name, change));
	const snapping = useSelector(snapAtom);
	return (
		<>
			<InspectorSection title="Part">
				<CommitTextInput
					label="Name"
					value={name}
					validate={(text) => partNameError(robot, text, name)}
					onCommit={(text) => {
						editRobot((json) => renamePart(json, name, text));
						selectionAtom.set({ nodes: selection, part: text });
					}}
				/>
				<EntryField value={part.entry} onChange={(entry) => update((json) => ({ ...json, entry }))} />
				<Selector
					label="Rides on"
					size="sm"
					hasClear
					placeholder="The robot"
					value={part.parent ?? null}
					options={parentChoices(robot, name)}
					onChange={(parent) => update((json) => ({ ...json, parent: parent ?? undefined }))}
				/>
			</InspectorSection>
			<InspectorSection title="Pivot">
				<TransformFields value={part.origin} onChange={(origin) => update((json) => ({ ...json, origin }))} />
				<FieldPair>
					<Button
						label="Center on nodes"
						size="sm"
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
			<LimitsSection parts={robot.parts!} part={part} onChange={update} />
			<PartNodes model={model} part={part} claimed={claimed} missing={missing} selection={selection} />
			<InspectorSection title="Delete">
				<Button
					label="Delete part"
					size="sm"
					variant="destructive"
					onClick={() => {
						editRobot((json) => deletePart(json, name));
						selectionAtom.set({ nodes: [], part: undefined });
					}}
				/>
			</InspectorSection>
		</>
	);
}

/** Why the selected nodes can't be claimed by a part, see "Which nodes can be claimed" in the spec */
function claimProblem(model: EditorModel, claims: Claims, robot: RobotJson, nodes: readonly number[]) {
	const ambiguous = nodes.find((node) => model.nodes[node]!.ambiguous);
	if (ambiguous !== undefined) {
		const { name } = model.nodes[ambiguous]!;
		return `${name} can't be told apart from another "${name}" beside it, since the model doesn't record IDs.`;
	}
	const claimed = nodes.find((node) => claims.claimer[node] !== -1);
	return claimed === undefined
		? undefined
		: `${model.nodes[claimed]!.name} is already ${robot.parts![claims.claimer[claimed]!]!.name}'s.`;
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
	const partName = name.trim() === '' ? newPartName(robot) : name.trim();
	const problem = claimProblem(model, claims, robot, nodes);
	const nameError = partNameError(robot, partName);
	// Nodes inside one part's ride on it, see "Create a part" in the spec
	const owners = new Set(nodes.map((node) => claims.owner[node]!));
	const [owner] = owners;
	const parent = owners.size === 1 && owner !== -1 ? robot.parts?.[owner!]?.name : undefined;
	const references = nodes.map((node) => referenceOf(model.nodes[node]!));
	const label = nodes.length === 1 ? model.nodes[nodes[0]!]!.name : `${nodes.length} nodes`;
	const them = nodes.length === 1 ? 'it' : 'them';
	const note =
		problem ?? `Make ${them} a part to move ${them} by an entry${parent === undefined ? '' : `, riding on ${parent}`}.`;
	return (
		<>
			<InspectorSection title={label}>
				<InspectorNote>{note}</InspectorNote>
				<TextInput
					label="Part name"
					size="sm"
					width="100%"
					value={name}
					placeholder={newPartName(robot)}
					status={name === '' || nameError === undefined ? undefined : { type: 'error', message: nameError }}
					onChange={setName}
				/>
				<Button
					label="Make part"
					size="sm"
					variant="primary"
					isDisabled={problem !== undefined || nameError !== undefined}
					onClick={() => {
						const origin = centerOf(model, nodes, mount);
						editRobot((json) =>
							addPart(json, {
								name: partName,
								nodes: references,
								parent,
								origin,
							}),
						);
						selectionAtom.set({ nodes, part: partName });
						setName('');
					}}
				/>
			</InspectorSection>
			<AddToPart robot={robot} references={references} disabled={problem !== undefined} />
		</>
	);
}

/** Add selected nodes to a part that already has nodes */
function AddToPart({
	robot,
	references,
	disabled,
}: {
	robot: RobotJson;
	references: readonly NodeReference[];
	disabled: boolean;
}) {
	const parts = (robot.parts ?? []).filter((part) => part.nodes !== undefined);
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
							editRobot((json) =>
								updatePart(json, to, (part) => ({ ...part, nodes: [...(part.nodes ?? []), ...references] })),
							);
						}
					}}
				/>
			</InspectorSection>
		)
	);
}

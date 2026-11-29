// The Robot editor's inspector for a part, and for nodes that aren't one, which can be made into one
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useSelector } from '@tanstack/react-store';
import { useEffect, useRef, useState } from 'react';
import type { Matrix4 } from 'three';
import { type Claims, type EditorModel, referenceOf } from '@/robot-editor/editor-model';
import { editRobot, namePartAtom, selectionAtom, snapAtom } from '@/robot-editor/editor-state';
import {
	CommitTextInput,
	FieldPair,
	InspectorNote,
	InspectorSection,
	TransformFields,
} from '@/robot-editor/inspector-fields';
import { AppActionMenu } from '@/components/app-context-menu';
import { isEnterKey } from '@/lib/keyboard';
import { EntryField } from '@/robot-editor/entry-field';
import { LimitsSection } from '@/robot-editor/limits-section';
import { centerOf, claimProblem, makePart, newPartParent, resetPart } from '@/robot-editor/node-actions';
import { deletePart, parentChoices, renamePart, setPartNodes, updatePart } from '@/robot-editor/part-edits';
import {
	type NamedPartJson,
	namedParts,
	type NodeReference,
	type PartJson,
	type RobotJson,
} from '@/three/project-schema';

function partNameError(robot: RobotJson, name: string, current?: string): string | undefined {
	if (name.trim() === '') {
		return 'Needs a name';
	}
	return name !== current && Object.hasOwn(robot.parts ?? {}, name) ? 'Another part has this name' : undefined;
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
	part: NamedPartJson;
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
					<AppActionMenu
						label="Part actions"
						items={() => [
							{
								label: 'Reset to defaults',
								description: "Its pivot, limits, and what it's attached to, as when it was made",
								disabled: !model || !claims || claimed.length === 0,
								onSelect: () => model && claims && resetPart(model, claims, robot, name, claimed, mount),
							},
							'separator',
							{
								label: 'Delete part',
								destructive: true,
								onSelect: () => {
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
				<EntryField value={part.entry} onChange={(entry) => update((json) => ({ ...json, entry }))} />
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
			<LimitsSection parts={robot.parts} part={part} onChange={update} />
			<PartNodes model={model} part={part} claimed={claimed} missing={missing} selection={selection} />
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
	const references = nodes.map((node) => referenceOf(model.nodes[node]!));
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
							editRobot((json) =>
								updatePart(json, to, (part) => ({
									...part,
									nodes: [...(part.nodes ?? []), ...references],
								})),
							);
						}
					}}
				/>
			</InspectorSection>
		)
	);
}

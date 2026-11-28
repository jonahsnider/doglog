// The Robot editor's inspector: the robot's settings, or the selected part's, or what to do with the selected nodes
import { Button } from '@astryxdesign/core/Button';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { colorVars, radiusVars, spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useSelector } from '@tanstack/react-store';
import { type Matrix4, Vector3 } from 'three';
import { boundsOf, type Claims, type EditorModel } from '@/robot-editor/editor-model';
import { editRobot, type Selection, selectionAtom } from '@/robot-editor/editor-state';
import { CommitTextInput, FieldPair, InspectorNote, InspectorSection } from '@/robot-editor/inspector-fields';
import { MountSection } from '@/robot-editor/mount-section';
import { round } from '@/robot-editor/part-edits';
import { NodesInspector, PartInspector } from '@/robot-editor/part-inspector';
import { defaultRobotDimensions, type RobotJson } from '@/three/project-schema';

const styles = stylex.create({
	inspector: { height: '100%', overflowY: 'auto' },
	parts: { display: 'flex', flexDirection: 'column', margin: 0, padding: 0, listStyle: 'none' },
	part: {
		display: 'flex',
		width: '100%',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: spacingVars['--spacing-2'],
		paddingBlock: spacingVars['--spacing-1'],
		paddingInline: spacingVars['--spacing-1-5'],
		borderWidth: 0,
		borderRadius: radiusVars['--radius-element'],
		backgroundColor: { default: 'transparent', ':hover': colorVars['--color-overlay-hover'] },
		color: 'inherit',
		fontFamily: 'inherit',
		fontSize: typeScaleVars['--text-label-size'],
		textAlign: 'start',
	},
	entry: {
		overflow: 'hidden',
		color: colorVars['--color-text-secondary'],
		fontSize: typeScaleVars['--text-supporting-size'],
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
	},
	missing: { color: colorVars['--color-text-error'] },
});

/** The part the selection is, picked in the inspector, or whose nodes are all selected */
function selectedPart(robot: RobotJson, claims: Claims | undefined, { nodes, part }: Selection): number | undefined {
	const parts = robot.parts ?? [];
	if (part !== undefined) {
		const index = parts.findIndex(({ name }) => name === part);
		return index === -1 ? undefined : index;
	}
	const index =
		nodes.length === 0
			? -1
			: (claims?.claimed.findIndex((claimed) => nodes.every((node) => claimed.includes(node))) ?? -1);
	return index === -1 ? undefined : index;
}

function RobotInspector({
	model,
	claims,
	robot,
	otherNames,
	mount,
	isNew,
	models,
}: {
	model: EditorModel | undefined;
	claims: Claims | undefined;
	robot: RobotJson;
	otherNames: readonly string[];
	mount: Matrix4;
	/** Added since the editor opened */
	isNew: boolean;
	/** The project's models, `undefined` while they're listed */
	models: readonly string[] | undefined;
}) {
	const dimensions =
		typeof robot.dimensions === 'number'
			? { length: robot.dimensions, width: robot.dimensions }
			: (robot.dimensions ?? defaultRobotDimensions);
	const setDimensions = (change: Partial<typeof dimensions>) =>
		editRobot((json) => ({ ...json, dimensions: { ...dimensions, ...change } }));
	return (
		<>
			<InspectorSection title="Robot">
				<CommitTextInput
					label="Name"
					value={robot.name}
					validate={(text) =>
						text.trim() === '' ? 'Needs a name' : otherNames.includes(text) ? 'Another robot has this name' : undefined
					}
					onCommit={(name) => editRobot((json) => ({ ...json, name }))}
				/>
			</InspectorSection>
			<MountSection model={model} robot={robot} isNew={isNew} models={models} />
			<InspectorSection title="Dimensions">
				<FieldPair>
					<NumberInput
						label="Length (m)"
						size="sm"
						step={0.01}
						min={0.01}
						value={dimensions.length}
						onChange={(length) => setDimensions({ length })}
					/>
					<NumberInput
						label="Width (m)"
						size="sm"
						step={0.01}
						min={0.01}
						value={dimensions.width}
						onChange={(width) => setDimensions({ width })}
					/>
				</FieldPair>
				{model && (
					<Button
						label="Measure the model"
						size="sm"
						tooltip="Select the bumpers to measure only them"
						onClick={() => {
							const size = boundsOf(model, model.roots, mount)?.getSize(new Vector3());
							if (size) {
								setDimensions({ length: round(size.x), width: round(size.y) });
							}
						}}
					/>
				)}
			</InspectorSection>
			<InspectorSection title="Parts">
				{(robot.parts ?? []).length === 0 ? (
					<InspectorNote>Select nodes of the model, then make them a part to move them by an entry.</InspectorNote>
				) : (
					<ul {...stylex.props(styles.parts)}>
						{(robot.parts ?? []).map((part, index) => (
							<li key={part.name}>
								<button
									type="button"
									{...stylex.props(styles.part)}
									onClick={() => selectionAtom.set({ nodes: claims?.claimed[index] ?? [], part: part.name })}
								>
									{part.name}
									<span {...stylex.props(styles.entry, (claims?.missing[index]?.length ?? 0) > 0 && styles.missing)}>
										{(claims?.missing[index]?.length ?? 0) > 0 ? 'Missing nodes' : (part.entry ?? 'No entry')}
									</span>
								</button>
							</li>
						))}
					</ul>
				)}
			</InspectorSection>
		</>
	);
}

export function Inspector({
	model,
	claims,
	robot,
	otherNames,
	mount,
	isNew,
	models,
}: {
	model: EditorModel | undefined;
	claims: Claims | undefined;
	robot: RobotJson;
	otherNames: readonly string[];
	mount: Matrix4;
	/** Added since the editor opened */
	isNew: boolean;
	/** The project's models, `undefined` while they're listed */
	models: readonly string[] | undefined;
}) {
	const selection = useSelector(selectionAtom);
	const part = selectedPart(robot, claims, selection);
	let contents;
	if (part !== undefined) {
		contents = (
			<PartInspector
				model={model}
				claims={claims}
				robot={robot}
				index={part}
				selection={selection.nodes}
				mount={mount}
			/>
		);
	} else if (model && claims && selection.nodes.length > 0) {
		contents = (
			<>
				<NodesInspector model={model} claims={claims} robot={robot} nodes={selection.nodes} mount={mount} />
				<InspectorSection title="Measure">
					<Button
						label="Use as the robot's dimensions"
						size="sm"
						onClick={() => {
							const size = boundsOf(model, selection.nodes, mount)?.getSize(new Vector3());
							if (size) {
								editRobot((json) => ({ ...json, dimensions: { length: round(size.x), width: round(size.y) } }));
							}
						}}
					/>
				</InspectorSection>
			</>
		);
	} else {
		contents = (
			<RobotInspector
				model={model}
				claims={claims}
				robot={robot}
				otherNames={otherNames}
				mount={mount}
				isNew={isNew}
				models={models}
			/>
		);
	}
	return (
		<aside aria-label="Inspector" {...stylex.props(styles.inspector)}>
			{contents}
		</aside>
	);
}

// The Robot editor's inspector: the robot's settings, or the selected part's, or what to do with the selected nodes
import { Button } from '@astryxdesign/core/Button';
import { Link } from '@astryxdesign/core/Link';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { colorVars, radiusVars, spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useSelector } from '@tanstack/react-store';
import CheckIcon from 'lucide-react/icons/check';
import type { Matrix4 } from 'three';
import { type Claims, type EditorModel, selectedPart } from '@/robot-editor/editor-model';
import { editRobot, selectionAtom } from '@/robot-editor/editor-state';
import { CommitTextInput, FieldPair, InspectorNote, InspectorSection } from '@/robot-editor/inspector-fields';
import { MountSection } from '@/robot-editor/mount-section';
import { centerModelOn, isCenteredOn, isSizeOf, measuredFrom, setDimensionsFrom } from '@/robot-editor/node-actions';
import { NodesInspector, PartInspector } from '@/robot-editor/part-inspector';
import { defaultRobotDimensions, namedParts, type RobotJson } from '@/three/project-schema';

const styles = stylex.create({
	inspector: { minHeight: 0, overflowY: 'auto' },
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

/** A button that shows its action is done with a check, and `done` as its tooltip, when it wouldn't change anything */
function ActionButton({
	label,
	done,
	tooltip,
	onClick,
}: {
	label: string;
	done: string | false;
	tooltip?: string;
	onClick: () => void;
}) {
	return (
		<Button
			label={label}
			size="sm"
			icon={done === false ? undefined : <CheckIcon />}
			tooltip={done === false ? tooltip : done}
			onClick={onClick}
		/>
	);
}

/** Measures the robot's dimensions from the whole model, and says which node they're the size of */
function MeasuredFrom({ model, robot, mount }: { model: EditorModel; robot: RobotJson; mount: Matrix4 }) {
	const from = measuredFrom(model, robot, mount);
	return (
		<>
			{typeof from === 'number' && (
				<InspectorNote>
					The size of{' '}
					<Link type="inherit" onClick={() => selectionAtom.set({ nodes: [from], part: undefined })}>
						{model.nodes[from]!.name}
					</Link>
				</InspectorNote>
			)}
			<ActionButton
				label="Measure the model"
				done={from === 'model' && "These are the whole model's dimensions"}
				tooltip="Select the bumpers to measure only them"
				onClick={() => setDimensionsFrom(model, model.roots, mount)}
			/>
		</>
	);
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
				{model && <MeasuredFrom model={model} robot={robot} mount={mount} />}
			</InspectorSection>
			<InspectorSection title="Parts">
				{namedParts(robot.parts).length === 0 ? (
					<InspectorNote>Select nodes of the model, then make them a part to move them by an entry.</InspectorNote>
				) : (
					<ul {...stylex.props(styles.parts)}>
						{namedParts(robot.parts).map((part, index) => (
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
				<InspectorSection title="Place and measure">
					<ActionButton
						label="Use as center"
						done={isCenteredOn(model, selection.nodes, mount) && "They're the robot's center"}
						tooltip="Center the selected nodes on the robot's origin, front to back and side to side"
						onClick={() => centerModelOn(model, selection.nodes)}
					/>
					<ActionButton
						label="Use as perimeter"
						done={isSizeOf(model, robot, selection.nodes, mount) && "They're the robot's perimeter"}
						tooltip="Set the robot's length and width to the selected nodes', ex. its bumpers"
						onClick={() => setDimensionsFrom(model, selection.nodes, mount)}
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

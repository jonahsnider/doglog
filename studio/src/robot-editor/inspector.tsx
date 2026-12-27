// The Robot editor's inspector: the robot's settings, or the selected part's, or what to do with the selected nodes
import { Link } from '@astryxdesign/core/Link';
import { FadingScrollArea } from '@/components/fading-scroll-area';
import { ExpressionInput } from '@/robot-editor/expression-input';
import { List, ListItem } from '@astryxdesign/core/List';
import { colorVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useSelector } from '@tanstack/react-store';
import type { Matrix4 } from 'three';
import { type Claims, type EditorModel, selectedPart } from '@/robot-editor/editor-model';
import { editRobot, selectionAtom } from '@/robot-editor/editor-state';
import {
	ActionButton,
	CommitTextInput,
	FieldPair,
	InspectorNote,
	InspectorSection,
} from '@/robot-editor/inspector-fields';
import { MountSection } from '@/robot-editor/mount-section';
import { round } from '@/robot-editor/part-edits';
import { centerModelOn, isCenteredOn, isSizeOf, measuredFrom, setDimensionsFrom } from '@/robot-editor/robot-measures';
import { NodesInspector, PartInspector } from '@/robot-editor/part-inspector';
import { defaultRobotDimensions, namedParts, type RobotJson } from '@doglog/dashboards/three/project-schema';

const styles = stylex.create({
	missing: { color: colorVars['--color-text-error'] },
	inspector: { minHeight: 0, display: 'flex', flexDirection: 'column' },
});

/** Says which node the robot's dimensions are the size of */
function MeasuredFrom({ model, robot, mount }: { model: EditorModel; robot: RobotJson; mount: Matrix4 }) {
	const from = measuredFrom(model, robot, mount);
	if (from === 'model') {
		return <InspectorNote>The size of the whole model</InspectorNote>;
	}
	return (
		typeof from === 'number' && (
			<InspectorNote>
				The size of{' '}
				<Link type="inherit" onClick={() => selectionAtom.set({ nodes: [from], part: undefined })}>
					{model.nodes[from]!.name}
				</Link>
			</InspectorNote>
		)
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
	const parts = namedParts(robot.parts);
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
					<ExpressionInput
						label="Length (m)"
						unit="m"
						step={0.01}
						min={0.01}
						value={dimensions.length}
						onChange={(length) => setDimensions({ length: round(length) })}
					/>
					<ExpressionInput
						label="Width (m)"
						unit="m"
						step={0.01}
						min={0.01}
						value={dimensions.width}
						onChange={(width) => setDimensions({ width: round(width) })}
					/>
				</FieldPair>
				{model && <MeasuredFrom model={model} robot={robot} mount={mount} />}
			</InspectorSection>
			<InspectorSection title="Parts">
				{parts.length === 0 ? (
					<InspectorNote>Select a mechanism on the robot to create a moving part.</InspectorNote>
				) : (
					<List density="compact" edge="flush">
						{parts.map((part, index) => (
							<ListItem
								key={part.name}
								label={part.name}
								description={
									(claims?.missing[index]?.length ?? 0) > 0 ? (
										<span {...stylex.props(styles.missing)}>Missing nodes</span>
									) : (
										(part.entry ?? 'No entry')
									)
								}
								onClick={() => selectionAtom.set({ nodes: claims?.claimed[index] ?? [], part: part.name })}
							/>
						))}
					</List>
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
				key={part}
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
						done={isCenteredOn(model, selection.nodes, mount)}
						tooltip="Center the selected nodes on the robot's origin, front to back and side to side"
						onClick={() => centerModelOn(model, selection.nodes)}
					/>
					<ActionButton
						label="Use as perimeter"
						done={isSizeOf(model, robot, selection.nodes, mount)}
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
			<FadingScrollArea label="Inspector">{contents}</FadingScrollArea>
		</aside>
	);
}

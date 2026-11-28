// The Robot editor page: a project's robot's CAD, its nodes, and an inspector that writes its config
import { IconButton } from '@astryxdesign/core/IconButton';
import { Selector } from '@astryxdesign/core/Selector';
import { Spinner } from '@astryxdesign/core/Spinner';
import { colorVars, radiusVars, spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useNavigate } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import Redo2Icon from 'lucide-react/icons/redo-2';
import Undo2Icon from 'lucide-react/icons/undo-2';
import { useEffect, useState } from 'react';
import type { Matrix4 } from 'three';
import { Group, Panel, Separator } from 'react-resizable-panels';
import { dragRegion } from '@/desktop/title-bar';
import { type Claims, claimsOf } from '@/robot-editor/editor-model';
import { type EditorModelState, useEditorModel, useMergedMeshes, useModelFiles } from '@/robot-editor/editor-meshes';
import { EditorRobot } from '@/robot-editor/editor-scene';
import {
	amendRobot,
	closeEditor,
	editedRobot,
	hasUnsavedChanges,
	openEditor,
	redo,
	selectRobot,
	sessionAtom,
	undo,
} from '@/robot-editor/editor-state';
import { editorHistory } from '@/robot-editor/history';
import { Inspector } from '@/robot-editor/inspector';
import { frontChoices, guessMount, guessUp } from '@/robot-editor/orient';
import { RobotMenu } from '@/robot-editor/robot-menu';
import { StageToolbar } from '@/robot-editor/stage-toolbar';
import { NodeTree } from '@/robot-editor/node-tree';
import { LeaveDialog, SaveButton } from '@/robot-editor/save-controls';
import type { RobotJson } from '@/three/project-schema';
import { transformMatrix } from '@/three/poses';
import type { RobotProject } from '@/three/robot-projects';
import { Scene3d } from '@/three/scene';

const styles = stylex.create({
	page: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 },
	header: {
		display: 'flex',
		flexShrink: 0,
		alignItems: 'center',
		gap: spacingVars['--spacing-2'],
		paddingInline: spacingVars['--spacing-3'],
		paddingBlock: spacingVars['--spacing-2'],
	},
	title: { margin: 0, fontSize: typeScaleVars['--text-label-size'], fontWeight: 600 },
	status: { color: colorVars['--color-text-secondary'], fontSize: typeScaleVars['--text-supporting-size'] },
	end: { display: 'flex', alignItems: 'center', gap: spacingVars['--spacing-1'], marginInlineStart: 'auto' },
	panels: { flex: 1, minHeight: 0 },
	side: { height: '100%', paddingTop: spacingVars['--spacing-1'], overflow: 'hidden' },
	stage: {
		position: 'relative',
		height: '100%',
		borderRadius: radiusVars['--radius-element'],
		backgroundColor: colorVars['--color-background-surface'],
		overflow: 'hidden',
	},
	centered: {
		display: 'flex',
		height: '100%',
		alignItems: 'center',
		justifyContent: 'center',
		padding: spacingVars['--spacing-4'],
	},
	separator: { width: spacingVars['--spacing-1-5'], outline: 'none' },
	banner: {
		position: 'absolute',
		insetInline: spacingVars['--spacing-2'],
		top: spacingVars['--spacing-2'],
		paddingBlock: spacingVars['--spacing-1-5'],
		paddingInline: spacingVars['--spacing-2'],
		borderRadius: radiusVars['--radius-element'],
		backgroundColor: colorVars['--color-background-muted'],
		fontSize: typeScaleVars['--text-supporting-size'],
		pointerEvents: 'none',
	},
});

function useEditorSession(project: RobotProject): string | undefined {
	const [error, setError] = useState<string>();
	useEffect(() => {
		openEditor(project).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)));
		editorHistory.current = {
			canTravel: (direction) =>
				(direction === 'undo' ? sessionAtom.get()?.past : sessionAtom.get()?.future)?.length !== 0,
			travel: (direction) => (direction === 'undo' ? undo() : redo()),
		};
		return () => {
			editorHistory.current = undefined;
			closeEditor();
		};
	}, [project]);
	return error;
}

/** The robot in 3D, or why it can't be shown */
function Stage({
	robot,
	modelState,
	claims,
	merged,
	mount,
}: {
	robot: RobotJson;
	modelState: EditorModelState | undefined;
	claims: Claims | undefined;
	merged: ReturnType<typeof useMergedMeshes>;
	mount: Matrix4;
}) {
	const message = (text: string) => <div {...stylex.props(styles.centered, styles.status)}>{text}</div>;
	if (robot.model === undefined) {
		return message('This robot has no model to pick parts from.');
	}
	if (modelState?.status === 'error') {
		return message(modelState.message);
	}
	if (merged.error !== undefined) {
		return message(`Couldn't prepare the model: ${merged.error}`);
	}
	if (modelState?.status !== 'loaded' || claims === undefined || merged.meshes === undefined) {
		return (
			<div {...stylex.props(styles.centered)}>
				<Spinner label="Loading the model" />
			</div>
		);
	}
	return (
		<>
			<Scene3d label={`${robot.name}'s model`}>
				<EditorRobot
					robot={robot}
					claims={claims}
					model={modelState.model}
					meshes={merged.meshes}
					pointable={merged.pointable}
					mount={mount}
					// Where the CAD placed them, see `placeRobotParts()`
					placements={(robot.parts ?? []).map(() => mount)}
				/>
			</Scene3d>
			<StageToolbar model={modelState.model} robot={robot} claims={claims} />
			{modelState.model.flattened && (
				<div {...stylex.props(styles.banner)}>
					This model has no nodes to pick parts from, its meshes were merged into one or two. Export it from CAD again,
					or compress it without flattening its nodes, ex. keeping its scene graph.
				</div>
			)}
		</>
	);
}

export function RobotEditor({ project }: { project: RobotProject }) {
	const error = useEditorSession(project);
	const session = useSelector(sessionAtom);
	const robot = session && editedRobot(session);
	const modelState = useEditorModel(project, robot?.json.model);
	const model = modelState?.status === 'loaded' ? modelState.model : undefined;
	const parts = robot?.json.parts ?? [];
	const claims = model && claimsOf(model, parts);
	// The body's nodes are merged in group 0, each part's in its own from 1
	const merged = useMergedMeshes(
		model,
		claims?.owner.map((owner) => owner + 1),
	);
	const mount = transformMatrix(robot?.json.mount);
	const models = useModelFiles(project);
	// The URL names the edited robot, so reloading opens it
	const navigate = useNavigate();
	const robotName = robot?.json.name;
	useEffect(() => {
		if (robotName !== undefined) {
			void navigate({ to: '/robot-editor', search: { robot: robotName }, replace: true });
		}
	}, [navigate, robotName]);
	// A robot whose model was just picked is placed by guessing once its model loads
	const orient = session?.orient !== undefined && session.orient === robot?.key;
	useEffect(() => {
		if (orient && model) {
			const up = guessUp(model);
			amendRobot((json) => ({ ...json, mount: guessMount(model, up, frontChoices(up)[0]!) }));
		}
	}, [orient, model]);

	if (error !== undefined) {
		return <div {...stylex.props(styles.centered, styles.status)}>{error}</div>;
	}
	if (!session || !robot) {
		return (
			<div {...stylex.props(styles.centered)}>
				<Spinner label="Opening the robot" />
			</div>
		);
	}

	return (
		<div {...stylex.props(styles.page)}>
			<div {...dragRegion} {...stylex.props(styles.header)}>
				<h1 {...stylex.props(styles.title)}>Robot editor</h1>
				<Selector
					label="Robot"
					isLabelHidden
					size="sm"
					value={robot.key}
					options={session.draft.map(({ key, json }) => ({ value: key, label: json.name }))}
					onChange={(key) => {
						if (key !== null) {
							selectRobot(key);
						}
					}}
				/>
				<RobotMenu models={models} />
				{merged.meshes !== undefined && !merged.pointable && (
					<span {...stylex.props(styles.status)}>Preparing to highlight nodes…</span>
				)}
				<div {...stylex.props(styles.end)}>
					<IconButton
						label="Undo"
						icon={<Undo2Icon />}
						variant="ghost"
						size="sm"
						isDisabled={session.past.length === 0}
						onClick={undo}
					/>
					<IconButton
						label="Redo"
						icon={<Redo2Icon />}
						variant="ghost"
						size="sm"
						isDisabled={session.future.length === 0}
						onClick={redo}
					/>
					<SaveButton unsaved={hasUnsavedChanges(session)} />
				</div>
			</div>
			<Group orientation="horizontal" {...stylex.props(styles.panels)}>
				<Panel defaultSize="18rem" minSize="10rem">
					<div {...stylex.props(styles.side)}>
						{model && claims && <NodeTree model={model} claims={claims} partNames={parts.map(({ name }) => name)} />}
					</div>
				</Panel>
				<Separator {...stylex.props(styles.separator)} />
				<Panel minSize="12rem">
					<div {...stylex.props(styles.stage)}>
						<Stage robot={robot.json} modelState={modelState} claims={claims} merged={merged} mount={mount} />
					</div>
				</Panel>
				<Separator {...stylex.props(styles.separator)} />
				<Panel defaultSize="20rem" minSize="14rem">
					<div {...stylex.props(styles.side)}>
						<Inspector
							model={model}
							claims={claims}
							robot={robot.json}
							otherNames={session.draft.filter(({ key }) => key !== robot.key).map(({ json }) => json.name)}
							mount={mount}
							isNew={!session.saved.some(({ key }) => key === robot.key)}
							models={models}
						/>
					</div>
				</Panel>
			</Group>
			<LeaveDialog />
		</div>
	);
}

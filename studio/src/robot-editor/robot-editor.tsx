// The Robot editor page: a project's robot's CAD, its nodes, and an inspector that writes its config
import { Button } from '@astryxdesign/core/Button';
import { Spinner } from '@astryxdesign/core/Spinner';
import { colorVars, radiusVars, shadowVars, spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useNavigate } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import FileExclamationPointIcon from 'lucide-react/icons/file-exclamation-point';
import { useEffect, useRef, useState } from 'react';
import type { Matrix4 } from 'three';
import { AppContextMenu } from '@/components/app-context-menu';
import { BackToDashboards, PageEmptyState } from '@/components/page-empty-state';
import { type Claims, claimsOf } from '@/robot-editor/editor-model';
import { type EditorModelState, useEditorModel, useMergedMeshes, useModelFiles } from '@/robot-editor/editor-meshes';
import { EditorRobot } from '@/robot-editor/editor-scene';
import { amendRobot, closeEditor, editedRobot, openEditor, redo, sessionAtom, undo } from '@/robot-editor/editor-state';
import { EditorHeader } from '@/robot-editor/editor-header';
import { editorHistory, editorHistoryChanged } from '@/robot-editor/history';
import { Inspector } from '@/robot-editor/inspector';
import { frontChoices, guessMount, guessUp } from '@/robot-editor/orient';
import { StageToolbar } from '@/robot-editor/stage-toolbar';
import { sceneMenu } from '@/robot-editor/node-actions';
import { NodeTree } from '@/robot-editor/node-tree';
import { LeaveDialog } from '@/robot-editor/save-controls';
import { namedParts, type RobotJson } from '@/three/project-schema';
import { transformMatrix } from '@/three/poses';
import { allowProjectAccess, ProjectAccessError, type RobotProject } from '@/three/robot-projects';
import { Scene3d, type Scene3dHandle } from '@/three/scene';

/** The widths of the node tree and inspector, which float over the 3D view, in pixels */
const treeWidth = 288;
const inspectorWidth = 320;
/** Space between the 3D view's edges and the panels over it, in pixels */
const gap = 8;

const styles = stylex.create({
	page: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 },
	status: { color: colorVars['--color-text-secondary'], fontSize: typeScaleVars['--text-supporting-size'] },
	stage: {
		position: 'relative',
		flex: 1,
		minHeight: 0,
		borderRadius: radiusVars['--radius-element'],
		backgroundColor: colorVars['--color-background-surface'],
		overflow: 'hidden',
	},
	fill: { width: '100%', height: '100%' },
	centered: {
		display: 'flex',
		height: '100%',
		alignItems: 'center',
		justifyContent: 'center',
		padding: spacingVars['--spacing-4'],
	},
	// Holds a panel over the 3D view, as tall as its content up to the view's height, so the robot shows below it
	float: {
		position: 'absolute',
		top: gap,
		bottom: gap,
		display: 'flex',
		flexDirection: 'column',
		pointerEvents: 'none',
	},
	start: { left: gap, width: treeWidth },
	end: { right: gap, width: inspectorWidth },
	panel: {
		display: 'flex',
		flexDirection: 'column',
		minHeight: 0,
		paddingTop: spacingVars['--spacing-2'],
		borderWidth: 1,
		borderStyle: 'solid',
		borderColor: colorVars['--color-border'],
		borderRadius: radiusVars['--radius-container'],
		backgroundColor: colorVars['--color-background-card'],
		boxShadow: shadowVars['--shadow-low'],
		pointerEvents: 'auto',
		overflow: 'hidden',
	},
	banner: {
		position: 'absolute',
		left: treeWidth + 2 * gap,
		right: inspectorWidth + 2 * gap,
		top: gap,
		paddingBlock: spacingVars['--spacing-1-5'],
		paddingInline: spacingVars['--spacing-2'],
		borderRadius: radiusVars['--radius-element'],
		backgroundColor: colorVars['--color-background-muted'],
		fontSize: typeScaleVars['--text-supporting-size'],
		pointerEvents: 'none',
	},
});

type OpenError = { readonly message: string; readonly needsAccess: boolean };

async function openOrFail(project: RobotProject, fail: (error: OpenError) => void): Promise<void> {
	try {
		await openEditor(project);
	} catch (error) {
		fail({
			message: error instanceof Error ? error.message : String(error),
			needsAccess: error instanceof ProjectAccessError,
		});
	}
}

/** Opens the project's robot, `retry` reads its config again, ex. after it's fixed or the web app is allowed access */
function useEditorSession(project: RobotProject): { error: OpenError | undefined; retry: () => void } {
	const [error, setError] = useState<OpenError>();
	useEffect(() => {
		void openOrFail(project, setError);
		editorHistory.current = {
			canTravel: (direction) =>
				(direction === 'undo' ? sessionAtom.get()?.past : sessionAtom.get()?.future)?.length !== 0,
			travel: (direction) => (direction === 'undo' ? undo() : redo()),
		};
		const subscription = sessionAtom.subscribe(editorHistoryChanged);
		editorHistoryChanged();
		return () => {
			subscription.unsubscribe();
			editorHistory.current = undefined;
			closeEditor();
			editorHistoryChanged();
		};
	}, [project]);
	const retry = async () => {
		// Asked from the click, before anything is awaited
		if (error?.needsAccess === true && !(await allowProjectAccess(project))) {
			return;
		}
		setError(undefined);
		await openOrFail(project, setError);
	};
	return { error, retry: () => void retry() };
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
	const scene = useRef<Scene3dHandle>(null);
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
			<AppContextMenu
				items={() => sceneMenu(modelState.model, claims, robot, mount, () => scene.current?.reset())}
				label="Node actions"
				triggerXstyle={styles.fill}
			>
				<Scene3d ref={scene} label={`${robot.name}'s model`} endInset={inspectorWidth + gap}>
					<EditorRobot
						robot={robot}
						claims={claims}
						model={modelState.model}
						meshes={merged.meshes}
						pointable={merged.pointable}
						mount={mount}
						// Where the CAD placed them, see `placeRobotParts()`
						placements={Object.keys(robot.parts ?? {}).map(() => mount)}
					/>
				</Scene3d>
			</AppContextMenu>
			<StageToolbar robot={robot} />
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
	const { error, retry } = useEditorSession(project);
	const session = useSelector(sessionAtom);
	const robot = session && editedRobot(session);
	const parts = namedParts(robot?.json.parts);
	// Parts with their own models aren't edited, see "Robots made from one model" in the spec
	const split = parts.some((part) => part.model !== undefined);
	const modelState = useEditorModel(project, split ? undefined : robot?.json.model);
	const model = modelState?.status === 'loaded' ? modelState.model : undefined;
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
		return (
			<PageEmptyState
				icon={<FileExclamationPointIcon />}
				title="Couldn't open the robot"
				description={error.message}
				actions={
					<>
						<Button label={error.needsAccess ? 'Allow access' : 'Try again'} variant="primary" onClick={retry} />
						<BackToDashboards />
					</>
				}
			/>
		);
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
			<EditorHeader
				session={session}
				robotKey={robot.key}
				models={models}
				preparing={!split && merged.meshes !== undefined && !merged.pointable}
			/>
			{split ? (
				<div {...stylex.props(styles.centered, styles.status)}>
					This robot&apos;s parts have their own models. The editor only edits robots made from one model, with each
					part picked from its nodes.
				</div>
			) : (
				<div {...stylex.props(styles.stage)}>
					<Stage robot={robot.json} modelState={modelState} claims={claims} merged={merged} mount={mount} />
					{model && claims && (
						<div {...stylex.props(styles.float, styles.start)}>
							<div {...stylex.props(styles.panel)}>
								<NodeTree model={model} claims={claims} robot={robot.json} mount={mount} />
							</div>
						</div>
					)}
					<div {...stylex.props(styles.float, styles.end)}>
						<div {...stylex.props(styles.panel)}>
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
					</div>
				</div>
			)}
			<LeaveDialog />
		</div>
	);
}

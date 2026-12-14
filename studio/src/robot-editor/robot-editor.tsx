import { Devices } from './devices-view';
import { Button } from '@astryxdesign/core/Button';
import { Spinner } from '@astryxdesign/core/Spinner';
import { colorVars, radiusVars, shadowVars, spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useNavigate } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import FileExclamationPointIcon from 'lucide-react/icons/file-exclamation-point';
import { useEffect, useState } from 'react';
import { BackToDashboards, PageEmptyState } from '@/components/page-empty-state';
import { claimsOf, type EditorModel } from '@/robot-editor/editor-model';
import { useEditorModel, useMergedMeshes, useModelFiles } from '@/robot-editor/editor-meshes';
import { Stage } from '@/robot-editor/editor-stage';
import {
	type EditorSession,
	amendRobot,
	closeEditor,
	editedRobot,
	openEditor,
	redo,
	sessionAtom,
	undo,
} from '@/robot-editor/editor-state';
import { EditorHeader } from '@/robot-editor/editor-header';
import { editorHistory, editorHistoryChanged } from '@/robot-editor/history';
import { Inspector } from '@/robot-editor/inspector';
import { frontChoices, guessMount, guessUp } from '@/robot-editor/orient';
import { NodeTree } from '@/robot-editor/node-tree';
import { LeaveDialog } from '@/robot-editor/save-controls';
import { namedParts } from '@doglog/dashboards/three/project-schema';
import { transformMatrix } from '@/three/poses';
import { allowProjectAccess, ProjectAccessError, type RobotProject } from '@/three/robot-projects';

/** The widths of the node tree and inspector, which float over the 3D view, in pixels */
const treeWidth = 288;
const inspectorWidth = 320;
/** Space between the 3D view's edges and the panels over it, in pixels */
const gap = 8;

const styles = stylex.create({
	// Scrolls sideways in a window too narrow for the node tree and inspector side by side
	scroller: { height: '100%', overflowX: 'auto', overflowY: 'hidden' },
	page: {
		display: 'flex',
		flexDirection: 'column',
		height: '100%',
		minHeight: 0,
		minWidth: treeWidth + inspectorWidth + 3 * gap,
	},
	status: { color: colorVars['--color-text-secondary'], fontSize: typeScaleVars['--text-supporting-size'] },
	stage: {
		position: 'relative',
		flex: 1,
		minHeight: 0,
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

/** Says why a model's nodes can't be picked when they were merged, see "Flattened models" in the spec */
function FlattenedBanner({ model }: { model: EditorModel | undefined }) {
	return (
		model?.flattened === true && (
			<div {...stylex.props(styles.banner)}>
				This model has no nodes to pick parts from, its meshes were merged into one or two. Export it from CAD again, or
				compress it without flattening its nodes, ex. keeping its scene graph.
			</div>
		)
	);
}

function useRobotScene(project: RobotProject, session: EditorSession | undefined, showingDevices: boolean) {
	const robot = session && editedRobot(session);
	const parts = namedParts(robot?.json.parts);
	// Parts with their own models aren't edited, see "Robots made from one model" in the spec
	const split = parts.some((part) => part.model !== undefined);
	const modelState = useEditorModel(project, split || showingDevices ? undefined : robot?.json.model);
	const model = modelState?.status === 'loaded' ? modelState.model : undefined;
	const claims = model && claimsOf(model, parts);
	// The body's nodes are merged in group 0, each part's in its own from 1
	const merged = useMergedMeshes(
		model,
		claims?.owner.map((owner) => owner + 1),
	);
	const mount = transformMatrix(robot?.json.mount);
	// A robot whose model was just picked is placed by guessing once its model loads
	const orient = session?.orient !== undefined && session.orient === robot?.key;
	useEffect(() => {
		if (orient && model) {
			const up = guessUp(model);
			amendRobot((json) => ({ ...json, mount: guessMount(model, up, frontChoices(up)[0]!) }));
		}
	}, [orient, model]);

	return { split, modelState, model, claims, merged, mount };
}

export function RobotEditor({
	project,
	devices,
	target,
}: {
	project: RobotProject;
	devices: boolean | undefined;
	target: string | undefined;
}) {
	const { error, retry } = useEditorSession(project);
	const session = useSelector(sessionAtom);
	const robot = session && editedRobot(session);
	const showingDevices = devices ?? robot?.json.model === undefined;
	const { split, modelState, model, claims, merged, mount } = useRobotScene(project, session, showingDevices);
	const [modelsRevision, setModelsRevision] = useState(0);
	const models = useModelFiles(project, modelsRevision);
	// The URL names the edited robot, so reloading opens it
	const navigate = useNavigate();
	const robotName = robot?.json.name;
	useEffect(() => {
		if (robotName !== undefined) {
			void navigate({
				to: '/robot-editor',
				search: (search) =>
					search.robot === robotName ? search : { ...search, robot: robotName, devices: undefined, target: undefined },
				replace: true,
			});
		}
	}, [navigate, robotName]);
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
		<div {...stylex.props(styles.scroller)}>
			<div {...stylex.props(styles.page)}>
				<EditorHeader
					session={session}
					robotKey={robot.key}
					devices={showingDevices}
					onDevices={(value) =>
						void navigate({
							to: '/robot-editor',
							search: (search) => ({ ...search, devices: value, target: undefined }),
							replace: true,
						})
					}
					models={models}
					onModelSaved={() => setModelsRevision((revision) => revision + 1)}
					preparing={!split && merged.meshes !== undefined && !merged.pointable}
				/>
				{showingDevices ? (
					<Devices key={robot.key} robot={robot} session={session} target={target} />
				) : split ? (
					<div {...stylex.props(styles.centered, styles.status)}>
						This robot&apos;s parts have their own models. The editor only edits robots made from one model, with each
						part picked from its nodes.
					</div>
				) : (
					<div {...stylex.props(styles.stage)}>
						<Stage
							robot={robot.json}
							modelState={modelState}
							claims={claims}
							merged={merged}
							mount={mount}
							endInset={inspectorWidth + gap}
						/>
						<FlattenedBanner model={model} />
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
		</div>
	);
}

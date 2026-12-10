// The Robot editor's 3D view of the robot, with the model drawn as it loads, or why it can't be shown
import { Spinner } from '@astryxdesign/core/Spinner';
import { colorVars, radiusVars, shadowVars, spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useSelector } from '@tanstack/react-store';
import { useRef } from 'react';
import type { Matrix4 } from 'three';
import { AppContextMenu } from '@/components/app-context-menu';
import type { Claims } from '@/robot-editor/editor-model';
import type { EditorModelState, useMergedMeshes } from '@/robot-editor/editor-meshes';
import { EditorRobot, LoadingModel } from '@/robot-editor/editor-scene';
import { toolAtom } from '@/robot-editor/editor-state';
import { sceneMenu } from '@/robot-editor/node-actions';
import { StageToolbar } from '@/robot-editor/stage-toolbar';
import type { RobotJson } from '@doglog/dashboards/three/project-schema';
import { Scene3d, type Scene3dHandle } from '@/three/scene';

const styles = stylex.create({
	message: {
		display: 'flex',
		height: '100%',
		alignItems: 'center',
		justifyContent: 'center',
		padding: spacingVars['--spacing-4'],
		color: colorVars['--color-text-secondary'],
		fontSize: typeScaleVars['--text-supporting-size'],
	},
	fill: { width: '100%', height: '100%' },
	// Over the 3D view, which shows the model as it loads
	loading: {
		position: 'absolute',
		inset: 0,
		display: 'flex',
		alignItems: 'center',
		justifyContent: 'center',
		pointerEvents: 'none',
	},
	// Stands out from the model drawn under it
	spinner: {
		display: 'flex',
		padding: spacingVars['--spacing-3'],
		borderRadius: radiusVars['--radius-container'],
		backgroundColor: colorVars['--color-background-card'],
		boxShadow: shadowVars['--shadow-low'],
	},
});

/** The robot in 3D, or why it can't be shown */
export function Stage({
	robot,
	modelState,
	claims,
	merged,
	mount,
	endInset,
}: {
	robot: RobotJson;
	modelState: EditorModelState | undefined;
	claims: Claims | undefined;
	merged: ReturnType<typeof useMergedMeshes>;
	mount: Matrix4;
	/** Pixels from the right edge the view cube stays clear of, see `Scene3d` */
	endInset: number;
}) {
	const scene = useRef<Scene3dHandle>(null);
	const tool = useSelector(toolAtom);
	const message = (text: string) => <div {...stylex.props(styles.message)}>{text}</div>;
	if (robot.model === undefined) {
		return message('This robot has no model to pick parts from.');
	}
	if (modelState?.status === 'error') {
		return message(modelState.message);
	}
	if (merged.error !== undefined) {
		return message(`Couldn't prepare the model: ${merged.error}`);
	}
	const model = modelState?.status === 'loaded' ? modelState.model : undefined;
	const resetView = () => scene.current?.reset();
	return (
		<>
			<AppContextMenu
				items={() =>
					model && claims && merged.meshes
						? sceneMenu(model, claims, robot, mount, resetView)
						: [{ label: 'Reset view', onSelect: resetView }]
				}
				label="Node actions"
				triggerXstyle={styles.fill}
			>
				<Scene3d ref={scene} label={`${robot.name}'s model`} endInset={endInset} boxSelecting={tool === 'box'}>
					{model && claims && merged.meshes ? (
						<EditorRobot
							robot={robot}
							claims={claims}
							model={model}
							meshes={merged.meshes}
							pointable={merged.pointable}
							mount={mount}
							// Where the CAD placed them, see `placeRobotParts()`
							placements={Object.keys(robot.parts ?? {}).map(() => mount)}
						/>
					) : (
						// Drawn as it's read, until its meshes are merged to be edited
						model && <LoadingModel key={robot.model} model={model} mount={mount} />
					)}
				</Scene3d>
			</AppContextMenu>
			{model && claims && merged.meshes ? (
				<StageToolbar robot={robot} claims={claims} />
			) : (
				<div {...stylex.props(styles.loading)}>
					<div {...stylex.props(styles.spinner)}>
						<Spinner size="lg" aria-label="Loading the model" />
					</div>
				</div>
			)}
		</>
	);
}

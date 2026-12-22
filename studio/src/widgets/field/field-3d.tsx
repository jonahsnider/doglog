// The field widget in 3D, see `@/three/field-scene`
import HouseIcon from 'lucide-react/icons/house';
import XIcon from 'lucide-react/icons/x';
import { useRef, useState } from 'react';
import { IconButton } from '@astryxdesign/core/IconButton';
import { colorVars, radiusVars, spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useDataVersion } from '@/data/data-store';
import { FittedEntryName } from '@/entries/fitted-entry-name';
import { useWidgetMenu } from '@/panes/widget-menu';
import { FieldDrawings, type FieldDrawingProps } from '@/three/field-drawings';
import { FloorPointer, type FloorProjection, SeasonField } from '@/three/field-scene';
import { useRobotProjects } from '@/three/robot-projects';
import { Scene3d, type Scene3dHandle } from '@/three/scene';
import { useCursorTime, usePlaying } from '@/timeline/timeline';
import { setCameraMatch, useCameraMatch } from '@/widgets/field/camera-match';
import type { Field3dProps } from '@/widgets/field/field';
import { type FieldCoordinates, type FieldPoint, toBlueWall } from '@/widgets/field/geometry';
import { fieldValueAt } from '@/widgets/field/data';
import { UnavailableNote } from '@/widgets/field/image';
import { fieldLegendItems, usePartGroups } from '@/widgets/field/legend-items';
import { robotDrawings } from '@/widgets/field/robot-drawings';
import { Readout } from '@/widgets/field/readout';
import { useCopyPosition } from '@/widgets/field/copy-position';
import { isRobotBinding, missingRobotNotes } from '@/widgets/field/robots';
import { useRobotFollow } from '@/widgets/field/robot-follow';
import { isAttachedRole } from '@doglog/dashboards/widgets/field/roles';
import { useSeasonFile } from '@/widgets/field/season-files';
import { fieldSeason } from '@/widgets/field/seasons';
import { useFieldCameras } from '@/widgets/field/use-field-cameras';
import { useFieldTools } from './use-field-tools';
import { FieldProjector, type FieldProjection } from '@/three/field-projection';
import { anchor } from '@/three/field-poses';
import { sceneField } from './scene-field';
import { FollowContext } from '@/widgets/legend/follow-context';
import { OverlayLegend } from '@/widgets/legend/overlay-legend';
import { SceneControls } from '@/widgets/scene-controls';
import { useMechanisms } from '@/widgets/use-mechanisms';
import { useSceneControls } from '@/widgets/use-scene-controls';
import type { WidgetBinding } from '@/widgets/widget-type';

const styles = stylex.create({
	stage: { position: 'relative', height: '100%' },
	// Fits the scene to the matched camera's aspect ratio
	matched: { display: 'grid', placeItems: 'center', containerType: 'size' },
	scene: { position: 'relative', overflow: 'hidden', touchAction: 'none', width: '100%', height: '100%' },
	drawing: { cursor: 'crosshair' },
	overlay: {
		pointerEvents: 'none',
		position: 'absolute',
		inset: 0,
		display: 'flex',
		flexDirection: 'column',
		paddingInline: spacingVars['--spacing-1-5'],
		paddingBottom: spacingVars['--spacing-1-5'],
	},
	followBadge: {
		position: 'absolute',
		top: spacingVars['--spacing-1-5'],
		right: spacingVars['--spacing-1-5'],
		display: 'flex',
		maxWidth: '50%',
		alignItems: 'center',
		gap: spacingVars['--spacing-1'],
		paddingInlineStart: spacingVars['--spacing-1-5'],
		borderRadius: radiusVars['--radius-element'],
		backgroundColor: colorVars['--color-background-surface'],
		fontSize: typeScaleVars['--text-supporting-size'],
		lineHeight: '1rem',
	},
	followLabel: { display: 'flex', gap: '0.25em', minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden' },
	followName: { minWidth: '40%', flexShrink: 100 },
	followDetails: { overflow: 'hidden', textOverflow: 'ellipsis' },
});

const isAttached = (binding: WidgetBinding) => isAttachedRole(binding.role?.id);

export function Field3d(props: Field3dProps) {
	const { annotations, bindings, options, paneId, layout, viewToggle, pointerIn, lookDown } = props;
	const time = useCursorTime();
	const playing = usePlaying();
	// Values at the cursor change as samples arrive
	useDataVersion();
	const scene = useRef<Scene3dHandle>(null);
	const sceneElement = useRef<HTMLDivElement>(null);
	const season = fieldSeason(options['season']);
	const model = useSeasonFile(season, 'model');
	// Switching from 2D waits for the model, instead of swapping the 2D view for the field's outline while it loads
	const [fieldReady, setFieldReady] = useState(false);
	const field = sceneField(options, season);
	const coordinates: FieldCoordinates = options['coordinates'] === 'center' ? 'center' : 'blue-wall';
	const mechanisms = useMechanisms(bindings);
	const projects = useRobotProjects();
	// Every option has a value, empty when a text option isn't set
	const widgetRobot = options['robot']!;
	const cameraMatch = useCameraMatch(paneId);
	const exitCameraMatch = () => setCameraMatch(paneId, undefined);
	const cameraMatched = cameraMatch !== undefined;
	const [ResetIcon, resetLabel] = cameraMatched ? [XIcon, 'Exit camera match'] : [HouseIcon, 'Reset view'];
	const showControls = bindings.length === 0 && !cameraMatched;
	const controls = useSceneControls(showControls);

	const partGroups = usePartGroups();
	/** The robot under the pointer, so its binding can be removed by middle-clicking it or from the context menu */
	const [pointed, setPointed] = useState<string>();
	const [pointer, setPointer] = useState<FieldPoint>();
	const [overField, setOverField] = useState(false);
	const { copied, copyMenuItems } = useCopyPosition(pointer, overField);
	const movePointer = (point: FieldPoint | undefined) => {
		// The last position stays shown while it fades out
		if (point) {
			setPointer(toBlueWall(point, coordinates, season));
		}
		setOverField(point !== undefined);
	};
	const projectFloor = useRef<FloorProjection>(null);
	const [projection, setProjection] = useState<FieldProjection>({ project: () => undefined, pick: () => undefined });
	const valueOf = (binding: WidgetBinding) =>
		binding.hidden || binding.entry === undefined || time === undefined
			? undefined
			: fieldValueAt(binding.entry, time, playing);

	// Parts and mechanisms are drawn on the robots they're connected to, or on the only robot
	const robotDrawing = robotDrawings(bindings, valueOf, mechanisms, widgetRobot);
	const notes = missingRobotNotes(bindings, projects, widgetRobot);
	const {
		controls: followControls,
		legend: followedInLegend,
		following,
		followed,
		stopFollowing,
		followMenuItems,
	} = useRobotFollow(scene, bindings, valueOf, coordinates, season, cameraMatched, time);
	useWidgetMenu((binding, target, point) => ({
		contextual: [
			...copyMenuItems(sceneElement.current, target, point, (origin) => {
				const position = projectFloor.current?.()(origin);
				return position && toBlueWall(position, coordinates, season);
			}),
			...followMenuItems(binding),
		],
	}));
	const { legend, cameraImages } = useFieldCameras({
		items: fieldLegendItems(bindings, {
			view: '3d',
			time,
			mechanisms,
			notes,
			followed: followedInLegend,
			robot: widgetRobot,
			partGroups,
		}),
		paneId,
		layout,
		hasPose: (binding) => valueOf(binding) !== undefined,
	});

	const drawings = bindings.flatMap((binding, index): FieldDrawingProps[] => {
		const value = valueOf(binding);
		const image = cameraImages.get(binding.id);
		if (value === undefined || isAttached(binding) || (binding.role?.id === 'camera' && image === undefined)) {
			return [];
		}
		const sources = binding.sources.flatMap((source) => {
			const sourceValue = valueOf(source);
			return sourceValue === undefined ? [] : [{ binding: source, value: sourceValue }];
		});
		return [
			{
				binding,
				value,
				sources,
				bindingIndex: index,
				...(isRobotBinding(binding) && { robot: robotDrawing(binding) }),
				...(image && { image }),
				onPoint: (id, on) => setPointed((current) => (on ? id : current === id ? undefined : current)),
			},
		];
	});

	const tools = useFieldTools({
		stagedGamePieces: options['stagedGamePieces'] !== 'hidden',
		annotations,
		season,
		coordinates,
		bindings,
		valueOf,
		three: true,
		linkAnchor: anchor,
		...projection,
		floor: () => projectFloor.current?.() ?? (() => undefined),
	});
	const followBadge = stylex.props(styles.followBadge);
	return (
		// Marks the robot under the pointer, see `bindingIdAt()` in the pane
		<div {...stylex.props(styles.stage, cameraMatched && styles.matched)} data-binding-id={pointed}>
			<div
				ref={sceneElement}
				{...stylex.props(styles.scene, annotations.tool !== undefined && styles.drawing)}
				{...controls.handlers}
				onPointerDownCapture={(event) => {
					controls.handlers.onPointerDownCapture?.(event);
					tools.start(event);
				}}
				onPointerMove={tools.move}
				onPointerUp={tools.finish}
				onPointerCancel={tools.cancel}
				onLostPointerCapture={tools.cancel}
				onPointerLeave={() => {
					tools.leave();
					movePointer(undefined);
				}}
				onDoubleClickCapture={(event) => {
					if (annotations.tool) {
						event.stopPropagation();
					}
				}}
				style={
					cameraMatch && {
						width: `min(100cqw, calc(100cqh * ${cameraMatch.aspect}))`,
						height: `min(100cqh, calc(100cqw / ${cameraMatch.aspect}))`,
					}
				}
			>
				<Scene3d
					ref={scene}
					field={field}
					label={`Robot poses on the ${season.year} field`}
					following={following}
					onStopFollowing={stopFollowing}
					viewKey={paneId}
					cameraMatch={cameraMatch}
					onExitCameraMatch={exitCameraMatch}
					lookDown={{ ...lookDown, ready: fieldReady }}
				>
					<SeasonField season={season} options={options} onReady={() => setFieldReady(true)} />
					<FieldDrawings coordinates={coordinates} size={season} drawings={drawings} />
					{annotations.tool && <FieldProjector onChange={setProjection} />}
					<FloorPointer ref={projectFloor} size={season} pointerIn={pointerIn} onMove={movePointer} />
				</Scene3d>
				{tools.overlay}
			</div>
			<div {...stylex.props(styles.overlay)}>
				<FollowContext value={followControls}>
					{/* Beside the follow chip while following */}
					<OverlayLegend
						items={legend}
						endInset={followed === undefined ? undefined : `calc(50% + ${spacingVars['--spacing-1-5']})`}
					/>
				</FollowContext>
				<SceneControls view="3d" visible={controls.visible} disabled={!showControls} />
				<Readout
					pointer={pointer}
					hovered={overField}
					copied={copied}
					tool={annotations.tool}
					onToggle={annotations.toggle}
					angle={false}
					isShown={cameraMatched}
					actions={
						<IconButton
							label={resetLabel}
							tooltip={resetLabel}
							icon={<ResetIcon />}
							variant="ghost"
							size="sm"
							onClick={() => {
								controls.input();
								stopFollowing();
								scene.current?.reset();
							}}
						/>
					}
				>
					{viewToggle}
				</Readout>
			</div>
			{model.failed && <UnavailableNote year={season.year} />}
			{followed !== undefined && (
				<div className={`${followBadge.className} capture-invisible`}>
					<span {...stylex.props(styles.followLabel)}>
						Following
						<span {...stylex.props(styles.followName)}>
							<FittedEntryName name={followed.name} distinctFrom={followed.names} />
						</span>
						<span {...stylex.props(styles.followDetails)}>{followed.details}</span>
					</span>
					<IconButton label="Stop following" icon={<XIcon />} variant="ghost" size="sm" onClick={stopFollowing} />
				</div>
			)}
		</div>
	);
}

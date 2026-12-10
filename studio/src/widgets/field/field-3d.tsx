// The field widget in 3D, see `@/three/field-scene`
import HouseIcon from 'lucide-react/icons/house';
import XIcon from 'lucide-react/icons/x';
import { Suspense, useRef, useState } from 'react';
import { IconButton } from '@astryxdesign/core/IconButton';
import { colorVars, radiusVars, spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useDataVersion } from '@/data/data-store';
import { useWidgetMenu } from '@/panes/widget-menu';
import { FieldDrawings, type FieldDrawingProps } from '@/three/field-drawings';
import { FieldFloor, FieldModel, FloorPointer, type FloorProjection, FloorSketch } from '@/three/field-scene';
import { useRobotProjects } from '@/three/robot-projects';
import { Scene3d, type Scene3dHandle } from '@/three/scene';
import { useCursorTime, usePlaying } from '@/timeline/timeline';
import { setCameraMatch, useCameraMatch } from '@/widgets/field/camera-match';
import type { FieldViewProps } from '@/widgets/field/field';
import { type FieldCoordinates, type FieldPoint, type FieldSize, toBlueWall } from '@/widgets/field/geometry';
import { fieldValueAt } from '@/widgets/field/data';
import { UnavailableNote } from '@/widgets/field/image';
import { fieldLegendItems, usePartGroups } from '@/widgets/field/legend-items';
import { robotDrawings } from '@/widgets/field/robot-drawings';
import { IdleHidden, Readout } from '@/widgets/field/readout';
import { useCopyPosition } from '@/widgets/field/copy-position';
import { isRobotBinding, missingRobotNotes } from '@/widgets/field/robots';
import { useRobotFollow } from '@/widgets/field/robot-follow';
import { isAttachedRole } from '@doglog/dashboards/widgets/field/roles';
import { useSeasonFile } from '@/widgets/field/season-files';
import { type FieldSeason, fieldSeason } from '@/widgets/field/seasons';
import { useFieldCameras } from '@/widgets/field/use-field-cameras';
import { useFloorPencil } from '@/widgets/field/use-floor-pencil';
import { widgetOptions } from '@doglog/dashboards/widgets/widget-info';
import { FollowContext } from '@/widgets/legend/follow-context';
import { OverlayLegend } from '@/widgets/legend/overlay-legend';
import { SceneControls } from '@/widgets/scene-controls';
import { useMechanisms } from '@/widgets/use-mechanisms';
import { useSceneControls } from '@/widgets/use-scene-controls';
import type { WidgetBinding } from '@/widgets/widget-type';
import type { OptionValues } from '@doglog/dashboards/widgets/widget-definition';

const styles = stylex.create({
	column: { display: 'flex', height: '100%', flexDirection: 'column', gap: spacingVars['--spacing-1'] },
	stage: { position: 'relative', minHeight: 0, flex: 1 },
	// Fits the scene to the matched camera's aspect ratio
	matched: { display: 'grid', placeItems: 'center', containerType: 'size' },
	scene: { width: '100%', height: '100%' },
	drawing: { cursor: 'crosshair' },
	overlay: {
		pointerEvents: 'none',
		position: 'absolute',
		inset: 0,
		display: 'flex',
		flexDirection: 'column',
		paddingInline: spacingVars['--spacing-1-5'],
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
	followLabel: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
});

/** Where the default view looks from for each orientation, the 2D view's bottom edge, in radians from +X */
const azimuths: Readonly<Record<string, number>> = {
	'blue-left': -Math.PI / 2,
	'red-left': Math.PI / 2,
	'blue-top': 0,
	'red-top': Math.PI,
};

const defaultFov = Number(widgetOptions.field.fov.default);

/** The field the scene draws, of `size`, seen from the orientation and field of view in the widget's options */
function sceneField(options: OptionValues, { length, width }: FieldSize) {
	return {
		length,
		width,
		azimuth: azimuths[options['orientation'] ?? ''] ?? -Math.PI / 2,
		fov: Number(options['fov']) || defaultFov,
	};
}

const isAttached = (binding: WidgetBinding) => isAttachedRole(binding.role?.id);

/** The season's field model, or its floor while the model loads or when it isn't available */
function SeasonField({ season, options }: { season: FieldSeason; options: OptionValues }) {
	const model = useSeasonFile(season, 'model');
	const image = useSeasonFile(season, 'image');
	const floor = <FieldFloor size={season} image={image.url} />;
	return model.url === undefined ? (
		floor
	) : (
		<Suspense fallback={floor}>
			<FieldModel
				url={model.url}
				aprilTags={season.aprilTags}
				stagedGamePieces={options['stagedGamePieces'] !== 'hidden'}
				seeThroughBorder={options['fieldBorder'] === 'see-through'}
			/>
		</Suspense>
	);
}

export function Field3d({ bindings, options, paneId, layout, viewToggle, pointerIn }: FieldViewProps) {
	const time = useCursorTime();
	const playing = usePlaying();
	// Values at the cursor change as samples arrive
	useDataVersion();
	const scene = useRef<Scene3dHandle>(null);
	const sceneElement = useRef<HTMLDivElement>(null);
	const season = fieldSeason(options['season']);
	const model = useSeasonFile(season, 'model');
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
	const pencil = useFloorPencil(projectFloor, movePointer, controls.handlers.onPointerDownCapture);

	const valueOf = (binding: WidgetBinding) =>
		binding.hidden || binding.entry === undefined || time === undefined
			? undefined
			: fieldValueAt(binding.entry, time, playing);

	// Parts and mechanisms are drawn on the robots they're connected to, or on the only robot
	const robotDrawing = robotDrawings(bindings, valueOf, mechanisms, widgetRobot);
	const onlyRobot = bindings.filter((binding) => binding.role?.id === 'robot').length === 1;

	const notes = missingRobotNotes(bindings, projects, widgetRobot);
	for (const binding of bindings) {
		if (isAttached(binding) && binding.entry !== undefined && binding.sources.length === 0 && !onlyRobot) {
			notes.set(binding.id, 'Connect to a robot');
		}
	}
	const {
		controls: followControls,
		legend: followedInLegend,
		following,
		label: followLabel,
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

	const followBadge = stylex.props(styles.followBadge);
	return (
		<div {...stylex.props(styles.column)}>
			{/* Marks the robot under the pointer, see `bindingIdAt()` in the pane */}
			<div {...stylex.props(styles.stage, cameraMatched && styles.matched)} data-binding-id={pointed}>
				<div
					ref={sceneElement}
					{...stylex.props(styles.scene, pencil.tool === 'pencil' && styles.drawing)}
					{...controls.handlers}
					{...pencil.handlers}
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
					>
						<SeasonField season={season} options={options} />
						<FieldDrawings coordinates={coordinates} size={season} drawings={drawings} />
						<FloorSketch points={pencil.points} />
						<FloorPointer ref={projectFloor} size={season} pointerIn={pointerIn} onMove={movePointer} />
					</Scene3d>
				</div>
				<div {...stylex.props(styles.overlay)}>
					<FollowContext value={followControls}>
						{/* Beside the follow chip while following */}
						<OverlayLegend
							items={legend}
							endInset={followLabel === undefined ? undefined : `calc(50% + ${spacingVars['--spacing-1-5']})`}
						/>
					</FollowContext>
					<SceneControls view="3d" visible={controls.visible} disabled={!showControls} />
				</div>
				{model.failed && <UnavailableNote year={season.year} />}
				{followLabel !== undefined && (
					<div className={`${followBadge.className} capture-invisible`}>
						<span {...stylex.props(styles.followLabel)}>{followLabel}</span>
						<IconButton label="Stop following" icon={<XIcon />} variant="ghost" size="sm" onClick={stopFollowing} />
					</div>
				)}
			</div>
			<Readout
				pointer={pointer}
				hovered={overField}
				copied={copied}
				tool={pencil.tool}
				onToggle={pencil.toggle}
				measure={false}
			>
				<IdleHidden isShown={cameraMatched}>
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
					{viewToggle}
				</IdleHidden>
			</Readout>
		</div>
	);
}

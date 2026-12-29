import { iconStyles } from '../../components/icon.stylex';
import { Icon } from '@astryxdesign/core/Icon';
import { colorVars, radiusVars, spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import BoxesIcon from 'lucide-react/icons/boxes';
import HouseIcon from 'lucide-react/icons/house';
import ListPlusIcon from 'lucide-react/icons/list-plus';
import SplineIcon from 'lucide-react/icons/spline';
import { useSelector } from '@tanstack/react-store';
import { useRef } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { type Entry, useDataVersion } from '@/data/data-store';
import { useSource } from '@/data/source';
import { Mechanism3d } from '@/three/mechanism-3d';
import type { PartEntry } from '@doglog/dashboards/three/robot-parts';
import { robotPartsStore } from '@/three/robot-parts-store';
import { Scene3d, type Scene3dHandle } from '@/three/scene';
import { viewCubeInset } from '@/three/view-cube';
import { useCursorTime } from '@/timeline/timeline';
import { partOf } from '@doglog/dashboards/widgets/config-bindings';
import type { LegendItem } from '@/widgets/legend/legend';
import { OverlayLegend } from '@/widgets/legend/overlay-legend';
import { MechanismCanvas } from '@/widgets/robot/mechanism-2d';
import { usePickedRobot } from '@/widgets/robot/picked-robot';
import { mechanismPlane } from '@doglog/dashboards/widgets/robot/roles';
import { SceneControls } from '@/widgets/scene-controls';
import { useMechanisms } from '@/widgets/use-mechanisms';
import { useSceneControls } from '@/widgets/use-scene-controls';
import { defaultRobot } from '@/widgets/robot/robot-option';
import { type View, ViewToggle } from '@/widgets/view-toggle';
import { NoDataNote } from '@/widgets/no-data';
import { WidgetEmpty } from '@/widgets/widget-empty';
import type { WidgetBinding, WidgetProps } from '@/widgets/widget-type';

const styles = stylex.create({
	root: { height: '100%', padding: spacingVars['--spacing-2'] },
	stage: {
		position: 'relative',
		display: 'flex',
		width: '100%',
		height: '100%',
		alignItems: 'center',
		justifyContent: 'center',
		containerType: 'size',
	},
	view: { display: 'flex', width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' },
	overlay: {
		pointerEvents: 'none',
		position: 'absolute',
		inset: 0,
		display: 'flex',
		flexDirection: 'column',
		paddingInline: spacingVars['--spacing-1-5'],
		paddingBottom: spacingVars['--spacing-10'],
	},
	// Along the bottom, letting drags between the controls through to the 3D view
	controls: {
		pointerEvents: 'none',
		position: 'absolute',
		insetInline: spacingVars['--spacing-1-5'],
		bottom: spacingVars['--spacing-1-5'],
		display: 'flex',
		alignItems: 'flex-end',
		gap: spacingVars['--spacing-2'],
	},
	// Back the translucent controls with the pane surface so floor labels can't show through them.
	control: {
		pointerEvents: 'auto',
		display: 'flex',
		minWidth: 0,
		borderRadius: radiusVars['--radius-element'],
		backgroundColor: colorVars['--color-background-surface'],
	},
	note: {
		alignItems: 'center',
		gap: spacingVars['--spacing-2'],
		paddingInline: spacingVars['--spacing-1-5'],
		color: colorVars['--color-text-secondary'],
		fontSize: typeScaleVars['--text-supporting-size'],
		lineHeight: '1rem',
	},
	reset: { marginInlineStart: 'auto' },
});

const mechanismIcon = <Icon icon={SplineIcon} size="sm" xstyle={iconStyles.inline} />;
const partsIcon = <Icon icon={BoxesIcon} size="sm" xstyle={iconStyles.inline} />;

function isMechanism(binding: WidgetBinding): boolean {
	return binding.entry?.kind === 'mechanism2d';
}

/** The binding that moves each part, by part name: the first one in its role that's shown and has an entry */
function shownPartBindings(bindings: readonly WidgetBinding[]): Map<string, WidgetBinding> {
	const shown = new Map<string, WidgetBinding>();
	for (const binding of bindings) {
		const part = partOf(binding.role?.id);
		if (part !== undefined && binding.entry !== undefined && !binding.hidden && !shown.has(part)) {
			shown.set(part, binding);
		}
	}
	return shown;
}

/** A binding listed for a part the robot doesn't have anymore, ex. after picking another robot */
function isMissingPart(binding: WidgetBinding, parts: readonly PartEntry[] | undefined): boolean {
	const part = partOf(binding.id);
	return part !== undefined && parts?.some(({ name }) => name === part) !== true;
}

// Samples change in place, so React Compiler needs the data version to read them again
function hasValue(entry: Entry | undefined, time: number | undefined, _dataVersion: number): boolean {
	return entry !== undefined && time !== undefined && entry.samples.valueAt(time) !== undefined;
}

function Empty2d({ mechanism }: { mechanism: WidgetBinding | undefined }) {
	const source = useSource();
	if (!source) {
		return <NoDataNote state={{ reason: undefined }} />;
	}
	if (!mechanism) {
		return (
			<WidgetEmpty
				icon={<ListPlusIcon />}
				title="No mechanism"
				description="Add a Mechanism2d entry to draw it in 2D, or switch to 3D."
			/>
		);
	}
	return <NoDataNote state={{ reason: `${mechanism.name} has no value at the cursor.` }} />;
}

export function Robot({ bindings, options, setOption }: WidgetProps) {
	const view: View = options['view'] === '2d' ? '2d' : '3d';
	const time = useCursorTime();
	const dataVersion = useDataVersion();
	const mechanisms = useMechanisms(bindings);
	const widgetRef = useRef<HTMLDivElement>(null!);
	const scene = useRef<Scene3dHandle>(null);
	const unbound = bindings.length === 0;
	const controls = useSceneControls(unbound);

	// 2D draws one mechanism, 3D moves each part with the first binding in its role, the rest with one pose array
	const robotName = options['robot'] ?? defaultRobot;
	const robotParts = useSelector(robotPartsStore, (parts) => parts[robotName]);
	const shown2d = bindings.find((binding) => isMechanism(binding) && !binding.hidden);
	const parts = bindings.find((binding) => binding.entry?.kind === 'struct[]' && !binding.hidden);
	const partBindings = shownPartBindings(bindings);
	const partEntries = new Map([...partBindings].map(([part, binding]) => [part, binding.entry!]));
	const { robot, note: robotNote, loading } = usePickedRobot(robotName, parts?.entry, partEntries);

	const note = (binding: WidgetBinding) => {
		if (isMissingPart(binding, robotParts)) {
			return 'No such part';
		}
		if (binding.entry === undefined || binding.hidden) {
			return undefined;
		}
		if (view === '2d') {
			return binding === shown2d ? undefined : '3D only';
		}
		const part = partOf(binding.role?.id);
		return isMechanism(binding) || binding === parts || (part !== undefined && partBindings.get(part) === binding)
			? undefined
			: 'Unused';
	};
	const legend = bindings.map((binding): LegendItem => {
		const text = note(binding);
		return {
			binding,
			icon: isMechanism(binding) ? mechanismIcon : partsIcon,
			dimmed: isMechanism(binding)
				? mechanisms.get(binding.name) === undefined
				: !hasValue(binding.entry, time, dataVersion),
			...(text !== undefined && { note: text }),
		};
	});

	const mechanism2d = shown2d && mechanisms.get(shown2d.name);

	return (
		<div data-capture-pending={view === '3d' && loading ? '' : undefined} {...stylex.props(styles.root)}>
			<div ref={widgetRef} {...stylex.props(styles.stage)}>
				<div {...stylex.props(styles.view)} {...(view === '3d' && controls.handlers)}>
					{view === '3d' ? (
						<Scene3d ref={scene} label="Robot">
							{robot}
							{bindings.map((binding) => {
								const mechanism = binding.hidden ? undefined : mechanisms.get(binding.name);
								return mechanism ? (
									<Mechanism3d key={binding.id} mechanism={mechanism} plane={mechanismPlane(binding)} />
								) : null;
							})}
						</Scene3d>
					) : mechanism2d ? (
						<MechanismCanvas mechanism={mechanism2d} />
					) : (
						<Empty2d mechanism={shown2d} />
					)}
				</div>
				<div {...stylex.props(styles.overlay)}>
					{/* Beside the view cube in 3D */}
					<OverlayLegend
						widgetRef={widgetRef}
						items={legend}
						roles={view === '3d'}
						endInset={view === '3d' ? viewCubeInset : undefined}
					/>
					{unbound && view === '3d' && <SceneControls view="3d" visible={controls.visible} />}
				</div>
				<div {...stylex.props(styles.controls)}>
					<div className={`capture-invisible ${stylex.props(styles.control).className}`}>
						<ViewToggle
							view={view}
							onChange={(next) => {
								controls.input();
								setOption('view', next);
							}}
						/>
					</div>
					{view === '3d' && robotNote !== undefined && (
						<span {...stylex.props(styles.control, styles.note)}>{robotNote}</span>
					)}
					{view === '3d' && (
						<div className={`capture-invisible ${stylex.props(styles.control, styles.reset).className}`}>
							<Button
								label="Reset view"
								icon={<HouseIcon />}
								size="sm"
								onClick={() => {
									controls.input();
									scene.current?.reset();
								}}
							/>
						</div>
					)}
				</div>
			</div>
		</div>
	);
}

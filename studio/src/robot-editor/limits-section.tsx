// The Robot editor's inspector section for a part's limits, which clamp its logged value and are swept in the preview
import { ExpressionInput } from '@/robot-editor/expression-input';
import { Selector } from '@astryxdesign/core/Selector';
import { colorVars, spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { InspectorNote, InspectorSection } from '@/robot-editor/inspector-fields';
import { axisStep, cadPose, limitsOf, sweptAxes } from '@/robot-editor/motion';
import { round } from '@/robot-editor/part-edits';
import { useEntry } from '@/data/data-store';
import { isAngleAxis, type PartJson, type RobotJson, transformAxes } from '@doglog/dashboards/three/project-schema';
import { axisUnit } from '@/three/robot-config';
import type { Transform } from '@/three/poses';

const styles = stylex.create({
	grid: {
		display: 'grid',
		gridTemplateColumns: 'auto minmax(0, 1fr) minmax(0, 1fr)',
		alignItems: 'center',
		gap: spacingVars['--spacing-1-5'],
	},
	heading: { color: colorVars['--color-text-secondary'], fontSize: typeScaleVars['--text-supporting-size'] },
	axis: { fontSize: typeScaleVars['--text-label-size'] },
});

type Axis = (typeof transformAxes)[number];

/** Names of the axes, and how far past where the CAD placed a part a new limit goes, in degrees or meters */
const axes: Record<Axis, { name: string; added: number }> = {
	x: { name: 'X', added: 0.1 },
	y: { name: 'Y', added: 0.1 },
	z: { name: 'Z', added: 0.1 },
	roll: { name: 'Roll', added: 90 },
	pitch: { name: 'Pitch', added: 90 },
	yaw: { name: 'Yaw', added: 90 },
};

/** A limit with an axis set or left out, leaving out the limit when it has no axes */
function withAxis(limit: Transform | undefined, axis: Axis, value: number | undefined): Transform | undefined {
	const { [axis]: _, ...others } = limit ?? {};
	const next = value === undefined ? others : { ...others, [axis]: value };
	return Object.keys(next).length === 0 ? undefined : next;
}

/** A part's limit with an axis set or left out, a number for a part with an axis */
function limitWith(json: PartJson, side: 'min' | 'max', axis: Axis, value: number | undefined) {
	return json.axis === undefined ? withAxis(limitsOf(json)[side], axis, value) : value;
}

export function LimitsSection({
	parts,
	part,
	onChange,
}: {
	parts: RobotJson['parts'];
	part: PartJson;
	onChange: (update: (json: PartJson) => PartJson) => void;
}) {
	const entry = useEntry(part.entry ?? '');
	const { min, max } = limitsOf(part);
	// A part with an axis has limits in its unit, and otherwise in degrees and meters
	const unitOf = (axis: Axis) =>
		part.axis === undefined
			? { scale: 1, label: isAngleAxis(axis) ? '°' : 'm' }
			: axisUnit({ axis: part.axis, unit: part.unit }, entry);
	// A part with an axis only has limits on it
	const limitable = part.axis === undefined ? transformAxes : [part.axis];
	const limited = limitable.filter((axis) => min?.[axis] !== undefined || max?.[axis] !== undefined);
	const unlimited = limitable.filter((axis) => min?.[axis] === undefined && max?.[axis] === undefined);
	const set = (side: 'min' | 'max', axis: Axis, value: number | null) =>
		onChange((json) => ({ ...json, [side]: limitWith(json, side, axis, value === null ? undefined : round(value)) }));
	const clamps = part.axis === undefined ? "Clamp its logged pose, in its parent's frame." : 'Clamp its logged value.';
	return (
		<InspectorSection title="Limits">
			<InspectorNote>
				{sweptAxes(part).length === 0
					? `${clamps} Set both limits on an axis to preview its motion.`
					: `${clamps} Axes with both limits move in the preview.`}
			</InspectorNote>
			{limited.length > 0 && (
				<div {...stylex.props(styles.grid)}>
					<span />
					<span {...stylex.props(styles.heading)}>Min</span>
					<span {...stylex.props(styles.heading)}>Max</span>
					{limited.map((axis) => {
						const unit = unitOf(axis);
						const label = `${axes[axis].name} (${unit.label})`;
						const step = axisStep(unit);
						const lower = min?.[axis];
						const upper = max?.[axis];
						// Limits are apart, and angles within a turn of each other
						const turn = isAngleAxis(axis) ? 360 / unit.scale : undefined;
						return [
							<span key={`${axis}-label`} {...stylex.props(styles.axis)}>
								{label}
							</span>,
							<ExpressionInput
								key={`${axis}-min`}
								label={`${label} min`}
								isLabelHidden
								unit={unit.label}
								step={step}
								hasClear
								placeholder="None"
								value={lower ?? null}
								min={upper === undefined || turn === undefined ? undefined : upper - turn}
								max={upper === undefined ? undefined : upper - step}
								onChange={(value) => set('min', axis, value)}
							/>,
							<ExpressionInput
								key={`${axis}-max`}
								label={`${label} max`}
								isLabelHidden
								unit={unit.label}
								step={step}
								hasClear
								placeholder="None"
								value={upper ?? null}
								min={lower === undefined ? undefined : lower + step}
								max={lower === undefined || turn === undefined ? undefined : lower + turn}
								onChange={(value) => set('max', axis, value)}
							/>,
						];
					})}
				</div>
			)}
			{unlimited.length > 0 && (
				<Selector
					// Empty again once a limit is added
					key={limited.join(',')}
					label="Add a limit"
					isLabelHidden
					size="sm"
					placeholder="Add a limit…"
					options={unlimited.map((axis) => ({ value: axis, label: `${axes[axis].name} (${unitOf(axis).label})` }))}
					onChange={(value) => {
						const axis = transformAxes.find((option) => option === value);
						if (axis !== undefined) {
							// From where the CAD placed it to a bit past it, for the preview to show
							const from = round(part.axis === undefined ? cadPose(parts, part)[axis] : (part.rest ?? 0));
							onChange((json) => ({
								...json,
								min: limitWith(json, 'min', axis, from),
								max: limitWith(json, 'max', axis, round(from + axes[axis].added / unitOf(axis).scale)),
							}));
						}
					}}
				/>
			)}
		</InspectorSection>
	);
}

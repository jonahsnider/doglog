// The Robot editor's inspector section for how a part's entry moves it, see "Part motion" in the spec
import { ExpressionInput } from '@/robot-editor/expression-input';
import { Selector } from '@astryxdesign/core/Selector';
import { type Entry, useEntry } from '@/data/data-store';
import { inferAngleUnit, inferUnit, isLength } from '@doglog/dashboards/data/units';
import { FieldPair, InspectorNote, InspectorSection } from '@/robot-editor/inspector-fields';
import { axisStep } from '@/robot-editor/motion';
import { round } from '@/robot-editor/part-edits';
import {
	angleUnits,
	isAngleAxis,
	lengthUnits,
	type PartJson,
	type PartUnit,
	type TransformAxis,
} from '@doglog/dashboards/three/project-schema';
import { axisUnit } from '@/three/robot-config';
import { formatRatio } from '@/tuning/expression';

const poseNote = "Its linked entry is a Pose3d placing its pivot, for a mechanism that doesn't move on one axis.";

const motions: readonly { value: TransformAxis | 'pose'; label: string }[] = [
	{ value: 'roll', label: 'Turns around X' },
	{ value: 'pitch', label: 'Turns around Y' },
	{ value: 'yaw', label: 'Turns around Z' },
	{ value: 'x', label: 'Slides along X' },
	{ value: 'y', label: 'Slides along Y' },
	{ value: 'z', label: 'Slides along Z' },
	{ value: 'pose', label: 'Follows a pose' },
];

/**
 * A part moved another way, keeping its value in CAD, unit, and limits while it moves the same kind of distance, and
 * its ratio while it still has an axis
 */
function withMotion(part: PartJson, motion: TransformAxis | 'pose'): PartJson {
	const { axis: _axis, rest, ratio, unit, min, max, ...others } = part;
	if (motion === 'pose') {
		return others;
	}
	const same = part.axis !== undefined && isAngleAxis(part.axis) === isAngleAxis(motion);
	return same ? { ...others, axis: motion, rest, ratio, unit, min, max } : { ...others, axis: motion, ratio };
}

/** The unit an entry's numbers are read in for a part's axis without its own `unit` */
function entryUnit(axis: TransformAxis, entry: Entry | undefined): string {
	if (isAngleAxis(axis)) {
		return entry ? inferAngleUnit(entry) : 'radians';
	}
	const unit = entry && inferUnit(entry);
	return unit && isLength(unit) ? unit.label : 'meters';
}

type Change = (update: (json: PartJson) => PartJson) => void;

/** A part with an axis's value in CAD and unit, which its limits are in too */
function AxisFields({ part, axis, onChange }: { part: PartJson; axis: TransformAxis; onChange: Change }) {
	const entry = useEntry(part.entry ?? '');
	const current = axisUnit({ axis, unit: part.unit }, entry);
	return (
		<>
			<FieldPair>
				<ExpressionInput
					label={`Value in CAD (${current.label})`}
					unit={current.label}
					step={axisStep(current)}
					value={part.rest ?? 0}
					// Left out of the config when it's 0
					onChange={(value) => onChange((json) => ({ ...json, rest: value === 0 ? undefined : round(value) }))}
				/>
				<Selector
					label="Unit"
					size="sm"
					value={part.unit ?? 'entry'}
					options={[
						{ value: 'entry', label: `From entry, ${entryUnit(axis, entry)}` },
						...(isAngleAxis(axis) ? angleUnits : lengthUnits).map((unit) => ({
							value: unit,
							label: unit.charAt(0).toUpperCase() + unit.slice(1),
						})),
					]}
					onChange={(value) => {
						const unit = [...angleUnits, ...lengthUnits].find((option): option is PartUnit => option === value);
						// Its value in CAD and limits stay where they are, in the new unit
						const factor = current.scale / axisUnit({ axis, unit }, entry).scale;
						const convert = (number: PartJson['min']) => (typeof number === 'number' ? round(number * factor) : number);
						onChange((json) => ({
							...json,
							unit,
							rest: json.rest === undefined ? undefined : round(json.rest * factor),
							min: convert(json.min),
							max: convert(json.max),
						}));
					}}
				/>
			</FieldPair>
			<ExpressionInput
				label="Ratio"
				formatValue={formatRatio}
				labelTooltip="How far the part moves per unit of its entry, ex. 0.5 for each stage of a cascade elevator whose entry is the carriage's height"
				step={0.1}
				value={part.ratio ?? 1}
				// Left out of the config at 1, and never 0, which wouldn't move the part
				onChange={(value) =>
					onChange((json) => ({
						...json,
						ratio: value === 0 || value === 1 ? undefined : value,
					}))
				}
			/>
		</>
	);
}

export function MotionSection({ part, onChange }: { part: PartJson; onChange: Change }) {
	const { axis } = part;
	return (
		<InspectorSection title="Motion">
			<Selector
				label="Moves"
				isLabelHidden
				size="sm"
				value={axis ?? 'pose'}
				options={[...motions]}
				onChange={(value) => {
					const motion = motions.find((option) => option.value === value)?.value;
					if (motion !== undefined) {
						onChange((json) => withMotion(json, motion));
					}
				}}
			/>
			{axis === undefined ? (
				<InspectorNote>{poseNote}</InspectorNote>
			) : (
				<AxisFields part={part} axis={axis} onChange={onChange} />
			)}
		</InspectorSection>
	);
}

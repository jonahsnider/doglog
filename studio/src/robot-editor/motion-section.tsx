// The Robot editor's inspector section for how a part's entry moves it, see "Part motion" in the spec
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { type Entry, useEntry } from '@/data/data-store';
import { inferAngleUnit, inferUnit } from '@/data/units';
import { FieldPair, InspectorNote, InspectorSection } from '@/robot-editor/inspector-fields';
import { round } from '@/robot-editor/part-edits';
import {
	angleUnits,
	isAngleAxis,
	lengthUnits,
	type PartJson,
	type PartUnit,
	type TransformAxis,
} from '@/three/project-schema';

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

/** A part moved another way, keeping its value in CAD, unit, and limits while it moves the same kind of distance */
function withMotion(part: PartJson, motion: TransformAxis | 'pose'): PartJson {
	const { axis: _axis, rest, unit, min, max, ...others } = part;
	if (motion === 'pose') {
		return others;
	}
	const same = part.axis !== undefined && isAngleAxis(part.axis) === isAngleAxis(motion);
	return same ? { ...others, axis: motion, rest, unit, min, max } : { ...others, axis: motion };
}

/** The unit an entry's numbers are read in for a part's axis without its own `unit` */
function entryUnit(axis: TransformAxis, entry: Entry | undefined): string {
	if (isAngleAxis(axis)) {
		return entry ? inferAngleUnit(entry) : 'radians';
	}
	const unit = entry && inferUnit(entry);
	return unit?.measure === 'length' ? unit.label : 'meters';
}

export function MotionSection({
	part,
	onChange,
}: {
	part: PartJson;
	onChange: (update: (json: PartJson) => PartJson) => void;
}) {
	const entry = useEntry(part.entry ?? '');
	const { axis } = part;
	const angle = axis !== undefined && isAngleAxis(axis);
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
				<FieldPair>
					<NumberInput
						label={angle ? 'Value in CAD (°)' : 'Value in CAD (m)'}
						size="sm"
						step={angle ? 1 : 0.01}
						value={part.rest ?? 0}
						// Left out of the config when it's 0
						onChange={(value) =>
							onChange((json) => ({ ...json, rest: value === null || value === 0 ? undefined : round(value) }))
						}
					/>
					<Selector
						label="Unit"
						size="sm"
						value={part.unit ?? 'entry'}
						options={[
							{ value: 'entry', label: `From entry, ${entryUnit(axis, entry)}` },
							...(angle ? angleUnits : lengthUnits).map((unit) => ({
								value: unit,
								label: unit.charAt(0).toUpperCase() + unit.slice(1),
							})),
						]}
						onChange={(value) => {
							const unit = [...angleUnits, ...lengthUnits].find((option): option is PartUnit => option === value);
							onChange((json) => ({ ...json, unit }));
						}}
					/>
				</FieldPair>
			)}
		</InspectorSection>
	);
}

import { colorChannelMax } from '@doglog/dashboards/widgets/leds';
import { colorHex, isHexColor } from '@/data/color';
import { parseStructSpecification, type StructDeclaration } from 'wpilib-struct';
import type { Entry } from '@/data/data-store';
import { quaternionYaw, structField } from '@/data/struct-fields';

const chassisSchema = 'double vx;double vy;double omega';
const wheelSchema = 'double left;double right';
const layouts = new Map(
	Object.entries({
		Rotation2d: 'double value',
		Rotation3d: 'Quaternion q',
		Quaternion: 'double w;double x;double y;double z',
		Translation2d: 'double x;double y',
		Translation3d: 'double x;double y;double z',
		Pose2d: 'Translation2d translation;Rotation2d rotation',
		Pose3d: 'Translation3d translation;Rotation3d rotation',
		Transform2d: 'Translation2d translation;Rotation2d rotation',
		Transform3d: 'Translation3d translation;Rotation3d rotation',
		Twist2d: 'double dx;double dy;double dtheta',
		ChassisSpeeds: chassisSchema,
		ChassisVelocities: chassisSchema,
		ChassisAccelerations: 'double ax;double ay;double alpha',
		DifferentialDriveWheelSpeeds: wheelSchema,
		DifferentialDriveWheelVelocities: wheelSchema,
		SwerveModuleVelocity: 'double velocity;Rotation2d angle',
		SwerveModuleState: 'double speed;Rotation2d angle',
		SwerveModulePosition: 'double distance;Rotation2d angle',
	}).map(([name, schema]) => [name, parseStructSpecification(schema)]),
);

const channels = ['red', 'green', 'blue'];

function matchesField(field: StructDeclaration, name: string, value: string) {
	return (
		field.name === name &&
		field.value === value &&
		field.arraySize === undefined &&
		field.bitWidth === undefined &&
		field.enumSpecification === undefined
	);
}

export function colorPreview(type: string, value: unknown, schemas: ReadonlyMap<string, readonly StructDeclaration[]>) {
	if (isHexColor(value)) {
		return value;
	}
	const max = colorChannelMax(type);
	if (max === undefined || type.endsWith('[]')) {
		return undefined;
	}
	const fields = schemas.get(type.slice('struct:'.length));
	if (
		fields?.length !== channels.length ||
		!fields.every((field, index) => matchesField(field, channels[index]!, max === 1 ? 'double' : 'uint8'))
	) {
		return undefined;
	}
	return colorHex(value, max);
}

const headingLabel = 'θ';
const labels = new Map([
	['velocity', 'v'],
	['left', 'L'],
	['right', 'R'],
	['dx', 'Δx'],
	['dy', 'Δy'],
	['dtheta', 'Δθ'],
	['omega', 'ω'],
	['alpha', 'α'],
]);
const angularUnits = new Map([
	[headingLabel, '°'],
	['dtheta', '°'],
	['omega', '°/s'],
	['alpha', '°/s²'],
]);

type Component = { label: string; value: number };
type PreviewPart = { label: string; value: string };

/** Format familiar structs only when their logged schema, including nested types, matches. */
export function formatStructPreview(
	entry: Entry,
	time: number,
	schemas: ReadonlyMap<string, readonly StructDeclaration[]>,
): PreviewPart[] | undefined {
	const name = entry.type.slice('struct:'.length);
	if (entry.kind !== 'struct' || !layouts.has(name) || name === 'Quaternion') {
		return undefined;
	}
	return readComponents(name, entry.samples.valueAt(time), schemas)?.map(({ label, value }) => {
		const unit = angularUnits.get(label);
		const number = unit === undefined ? value : (value * 180) / Math.PI;
		return { label: labels.get(label) ?? label, value: `${Number(number.toFixed(2))}${unit ?? ''}` };
	});
}

function readComponents(
	name: string,
	value: unknown,
	schemas: ReadonlyMap<string, readonly StructDeclaration[]>,
): Component[] | undefined {
	const layout = layouts.get(name);
	const fields = schemas.get(name);
	if (layout === undefined || fields?.length !== layout.length) {
		return undefined;
	}
	const parts: Component[] = [];
	for (const [index, expected] of layout.entries()) {
		const field = fields[index]!;
		if (!matchesField(field, expected.name, expected.value)) {
			return undefined;
		}
		const component = structField(value, field.name);
		if (field.value === 'double') {
			if (typeof component !== 'number') {
				return undefined;
			}
			parts.push({ label: name === 'Rotation2d' ? headingLabel : field.name, value: component });
		} else {
			const nested = readComponents(field.value, component, schemas);
			if (nested === undefined) {
				return undefined;
			}
			parts.push(...nested);
		}
	}
	// Project to the same components as the 2D previews, only after checking the full 3D definitions.
	if (name === 'Rotation3d') {
		return [{ label: headingLabel, value: quaternionYaw(structField(value, 'q')) }];
	}
	return name === 'Pose3d' || name === 'Transform3d' ? parts.filter(({ label }) => label !== 'z') : parts;
}

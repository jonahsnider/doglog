import { expect, test } from 'vite-plus/test';
import { parseStructSpecification } from 'wpilib-struct';
import { DataSet } from '@/data/data-set';
import { colorPreview, formatStructPreview } from './struct-preview';

test.each(['ChassisSpeeds', 'ChassisVelocities'])('shows %s with angular velocity in degrees per second', (type) => {
	const data = new DataSet(() => {});
	const speeds = data.addEntry('/Drive/Speeds', `struct:${type}`);
	data.addStructSchema(type, parseStructSpecification('double vx; double vy; double omega;'));
	data.addSample(speeds, 10, { vx: 1.234, vy: 0, omega: -Math.PI / 2 });
	expect(formatStructPreview(speeds, 10, data.structSchemas)).toEqual([
		{ label: 'vx', value: '1.23' },
		{ label: 'vy', value: '0' },
		{ label: 'ω', value: '-90°/s' },
	]);
});

function poseData(rotationSchema?: string) {
	const data = new DataSet(() => {});
	const pose = data.addEntry('/Drive/Pose', 'struct:Pose2d');
	data.addStructSchema('Pose2d', parseStructSpecification('Translation2d translation; Rotation2d rotation;'));
	data.addStructSchema('Translation2d', parseStructSpecification('double x; double y;'));
	if (rotationSchema !== undefined) {
		data.addStructSchema('Rotation2d', parseStructSpecification(rotationSchema));
	}
	data.addSample(pose, 10, { translation: { x: 12.34, y: 0 }, rotation: { value: (56 * Math.PI) / 180 } });
	return { data, pose };
}

test('shows a pose at the cursor as coordinates and degrees, including in replay', () => {
	const { data, pose } = poseData(' double value; ');
	data.addSample(pose, 20, { translation: { x: -1.234, y: 0.987 }, rotation: { value: -Math.PI / 4 } });
	data.publish();
	const replay = data.copyForReplay();

	expect(formatStructPreview(pose, 9, data.structSchemas)).toBeUndefined();
	expect(formatStructPreview(pose, 19, data.structSchemas)).toEqual([
		{ label: 'x', value: '12.34' },
		{ label: 'y', value: '0' },
		{ label: 'θ', value: '56°' },
	]);
	expect(formatStructPreview(replay.entries.get(pose.name)!, 20, replay.structSchemas)).toEqual([
		{ label: 'x', value: '-1.23' },
		{ label: 'y', value: '0.99' },
		{ label: 'θ', value: '-45°' },
	]);
});

test.each([undefined, 'float value', 'double value[1]', 'double value; double extra'])(
	'keeps the generic preview when the nested rotation schema is %s',
	(rotationSchema) => {
		const { data, pose } = poseData(rotationSchema);
		expect(formatStructPreview(pose, 10, data.structSchemas)).toBeUndefined();
	},
);

test('requires the declared field order, even when the decoded values have the expected shape', () => {
	const { data, pose } = poseData('double value');
	data.addStructSchema('Translation2d', parseStructSpecification('double y; double x'));
	expect(formatStructPreview(pose, 10, data.structSchemas)).toBeUndefined();
});

test.each([
	['Twist2d', 'double dx;double dy;double dtheta', { dx: 1, dy: 2, dtheta: -Math.PI / 4 }, 'Δx=1 Δy=2 Δθ=-45°'],
	[
		'ChassisAccelerations',
		'double ax;double ay;double alpha',
		{ ax: 1, ay: 2, alpha: Math.PI / 2 },
		'ax=1 ay=2 α=90°/s²',
	],
	[
		'SwerveModuleVelocity',
		'double velocity;Rotation2d angle',
		{ velocity: 2.4, angle: { value: Math.PI / 4 } },
		'v=2.4 θ=45°',
	],
	['DifferentialDriveWheelSpeeds', 'double left;double right', { left: 2.1, right: 2.4 }, 'L=2.1 R=2.4'],
	['DifferentialDriveWheelVelocities', 'double left;double right', { left: -1, right: 3 }, 'L=-1 R=3'],
] as const)('shows a compact %s preview', (type, schema, sample, expected) => {
	const data = new DataSet(() => {});
	data.addStructSchema('Rotation2d', parseStructSpecification('double value'));
	data.addStructSchema(type, parseStructSpecification(schema));
	const entry = data.addEntry('/Drive/Value', `struct:${type}`);
	data.addSample(entry, 10, sample);
	const preview = formatStructPreview(entry, 10, data.structSchemas);
	expect(preview?.map(({ label, value }) => `${label}=${value}`).join(' ')).toBe(expected);
});

function pose3dData(type = 'Pose3d') {
	const data = new DataSet(() => {});
	data.addStructSchema(type, parseStructSpecification('Translation3d translation; Rotation3d rotation'));
	data.addStructSchema('Translation3d', parseStructSpecification('double x; double y; double z'));
	data.addStructSchema('Rotation3d', parseStructSpecification('Quaternion q'));
	data.addStructSchema('Quaternion', parseStructSpecification('double w; double x; double y; double z'));
	const pose = data.addEntry('/Drive/Pose', `struct:${type}`);
	const heading = data.addEntry('/Drive/Heading', 'struct:Rotation3d');
	// 30° roll, 20° pitch, -60° yaw. Taking just the quaternion's z term gives the wrong heading.
	const rotation = { q: { w: 0.80133601, x: 0.30460425, y: 0.01781603, z: -0.5145478 } };
	data.addSample(pose, 10, { translation: { x: 12.34, y: 0, z: 2.5 }, rotation });
	data.addSample(heading, 10, rotation);
	return { data, pose, heading };
}

test.each(['Pose3d', 'Transform3d'])('shows only X, Y, and yaw for %s and only yaw for a 3D rotation', (type) => {
	const { data, pose, heading } = pose3dData(type);
	expect(formatStructPreview(pose, 10, data.structSchemas)).toEqual([
		{ label: 'x', value: '12.34' },
		{ label: 'y', value: '0' },
		{ label: 'θ', value: '-60°' },
	]);
	expect(formatStructPreview(heading, 10, data.structSchemas)).toEqual([{ label: 'θ', value: '-60°' }]);
});

test.each([
	['Translation3d', 'double x; double y; float z'],
	['Quaternion', 'double w; double x; double z; double y'],
])('checks the full nested %s schema before projecting a 3D pose', (name, schema) => {
	const { data, pose } = pose3dData();
	data.addStructSchema(name, parseStructSpecification(schema));
	expect(formatStructPreview(pose, 10, data.structSchemas)).toBeUndefined();
});

test('color previews require the matching channel types and order', () => {
	const rgb = { red: 1, green: 0, blue: 1 };
	const schemas = new Map([
		['Color', parseStructSpecification('double red;double green;double blue')],
		['Color8Bit', parseStructSpecification('uint8 red;uint8 green;uint8 blue')],
	]);
	expect(colorPreview('struct:Color', rgb, schemas)).toBe('#ff00ff');
	expect(colorPreview('struct:Color8Bit', rgb, schemas)).toBe('#010001');
	expect(colorPreview('struct:Color[]', [rgb], schemas)).toBeUndefined();
	schemas.set('Color', parseStructSpecification('double blue;double green;double red'));
	schemas.set('Color8Bit', parseStructSpecification('double red;double green;double blue'));
	expect(colorPreview('struct:Color', rgb, schemas)).toBeUndefined();
	expect(colorPreview('struct:Color8Bit', rgb, schemas)).toBeUndefined();
});

test('only complete hex color strings get a swatch', () => {
	expect(colorPreview('string', '#Fab604', new Map())).toBe('#Fab604');
	expect(colorPreview('string', 'color #fab604', new Map())).toBeUndefined();
	expect(colorPreview('string', '#abcdef00', new Map())).toBeUndefined();
});

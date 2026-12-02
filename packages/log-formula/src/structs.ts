// Units of the fields of WPILib's structs, which their schemas don't have. Nested structs, ex. a pose's `translation`,
// have their own entries. Fields whose unit depends on how they're used, ex. a profile's `position`, aren't listed.

const fields = (unit: string, ...names: string[]) => Object.fromEntries(names.map((name) => [name, unit]));

const mecanum = ['front_left', 'front_right', 'rear_left', 'rear_right'];

const structUnits: Readonly<Record<string, Readonly<Record<string, string>>>> = {
	// Geometry
	Translation2d: fields('m', 'x', 'y'),
	Translation3d: fields('m', 'x', 'y', 'z'),
	Rotation2d: { value: 'rad' },
	Twist2d: { dx: 'm', dy: 'm', dtheta: 'rad' },
	Twist3d: { ...fields('m', 'dx', 'dy', 'dz'), ...fields('rad', 'rx', 'ry', 'rz') },
	Rectangle2d: fields('m', 'xWidth', 'yWidth'),
	Ellipse2d: fields('m', 'xSemiAxis', 'ySemiAxis'),
	// Kinematics, with the names from before 2027
	ChassisVelocities: { vx: 'm/s', vy: 'm/s', omega: 'rad/s' },
	ChassisSpeeds: { vx: 'm/s', vy: 'm/s', omega: 'rad/s' },
	ChassisAccelerations: { ax: 'm/s^2', ay: 'm/s^2', alpha: 'rad/s^2' },
	SwerveModuleVelocity: { velocity: 'm/s' },
	SwerveModuleState: { speed: 'm/s' },
	SwerveModuleAccelerations: { acceleration: 'm/s^2' },
	SwerveModulePosition: { distance: 'm' },
	DifferentialDriveWheelVelocities: fields('m/s', 'left', 'right'),
	DifferentialDriveWheelSpeeds: fields('m/s', 'left', 'right'),
	DifferentialDriveWheelAccelerations: fields('m/s^2', 'left', 'right'),
	DifferentialDriveWheelPositions: fields('m', 'left', 'right'),
	MecanumDriveWheelVelocities: fields('m/s', ...mecanum),
	MecanumDriveWheelSpeeds: fields('m/s', ...mecanum),
	MecanumDriveWheelAccelerations: fields('m/s^2', ...mecanum),
	MecanumDriveWheelPositions: fields('m', ...mecanum),
	DifferentialDriveKinematics: { trackwidth: 'm' },
	// Control
	DifferentialDriveWheelVoltages: fields('V', 'left', 'right'),
	SimpleMotorFeedforward: { ks: 'V', dt: 's' },
	ElevatorFeedforward: { ks: 'V', kg: 'V', kv: 'V*s/m', ka: 'V*s^2/m', dt: 's' },
	ArmFeedforward: { ks: 'V', kg: 'V', kv: 'V*s/rad', ka: 'V*s^2/rad', dt: 's' },
	DifferentialDriveFeedforward: {
		kvLinear: 'V*s/m',
		kaLinear: 'V*s^2/m',
		kvAngular: 'V*s/rad',
		kaAngular: 'V*s^2/rad',
	},
	DCMotor: {
		nominal_voltage: 'V',
		stall_torque: 'N*m',
		stall_current: 'A',
		free_current: 'A',
		free_speed: 'rad/s',
	},
	// Trajectories
	HolonomicSample: { time: 's' },
	DifferentialSample: { time: 's', leftVelocity: 'm/s', rightVelocity: 'm/s' },
};

/**
 * The unit of a field of a WPILib struct, ex. `m` for `Translation2d`'s `x`, or `undefined` when it isn't a WPILib
 * struct's field or its unit depends on how it's used. Any struct named like WPILib's is read as WPILib's.
 *
 * @param type - The struct's name, ex. `Translation2d`
 * @param field - The field's name, ex. `x`
 */
export function structFieldUnit(type: string, field: string): string | undefined {
	return Object.hasOwn(structUnits, type) && Object.hasOwn(structUnits[type]!, field)
		? structUnits[type]![field]
		: undefined;
}

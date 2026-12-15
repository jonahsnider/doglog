import { expect, test } from 'vite-plus/test';
import { type EntryInfo, getEntryKind } from './entry-kind.ts';
import { convertUnit, inferAngleUnit, inferUnit, parseUnit } from './units.ts';

function entry(name: string, type: string, metadata: Record<string, unknown> = {}): EntryInfo {
	return { name, type, kind: getEntryKind(type), metadata };
}

test.each([
	['/Drive/Gyro/Yaw', 'struct:Rotation2d', { unit: 'deg' }, 'radians'],
	['/Drive/Gyro/Yaw', 'double', { unit: 'Degree' }, 'degrees'],
	['/Drive/Gyro/Yaw', 'double', { unit: '°' }, 'degrees'],
	['/Drive/Gyro/Yaw', 'double', { unit: 'R' }, 'rotations'],
	['/Drive/Gyro/YawDeg', 'double', { unit: 'rad' }, 'radians'],
	['/Arm/PivotDeg', 'double', { unit: 'amps' }, 'degrees'],
	['/Turret/AngleRotations', 'double', {}, 'rotations'],
	['/Drive/Yaw (°)', 'double', {}, 'degrees'],
	['/Drive/Yaw [°][2]', 'double', {}, 'degrees'],
	['/Drive/Gyro/yaw_degrees', 'double', {}, 'degrees'],
	['/Drive/Gyro/Yaw', 'double', { properties: { unit: 'Degree' }, source: 'NT' }, 'degrees'],
	['/Drive/Gyro/Yaw', 'double', {}, 'radians'],
	['/Intake/Roller/Speed', 'double', {}, 'radians'],
	['/Drive/FR/Angle', 'double', {}, 'radians'],
	['/Drive/R', 'double', {}, 'radians'],
])('%s (%s, %o) is in %s', (name, type, metadata, unit) => {
	expect(inferAngleUnit(entry(name, type, metadata))).toBe(unit);
});

test.each([
	['/Drive/VelocityMetersPerSec', {}, 'm/s'],
	['/Drive/LeftVelocityRPM', {}, 'rpm'],
	['/Elevator/AccelMetersPerSecSquared', {}, 'm/s²'],
	['/Elevator/MaxAccelerationMetersPerSec2', {}, 'm/s²'],
	['/Flywheel/MaxAccelerationRadPerSec2', {}, 'rad/s²'],
	['/Arm/MaxAccelerationDegreesPerSec2', {}, 'deg/s²'],
	['/Drive/DriveVelocityRadsPerSec', {}, 'rad/s'],
	['/Drive/SpeedMPS', {}, 'm/s'],
	['/Drive/AccelMPS2', {}, 'm/s²'],
	['/Drive/VelocityMetersPerSec[2]', {}, 'm/s'],
	['/Drive/Speed (m/s)', {}, 'm/s'],
	['/Drive/Accel [ft/s²]', {}, 'ft/s²'],
	['/Drive/Speed (m/s)', { unit: 'ft/s' }, 'ft/s'],
	['/Drive/Speed (m/s)/Value', {}, undefined],
	['/Drive/Samples[1]', {}, undefined],
	['/Drive/AMPS', {}, 'A'],
	['/Arm/CurrentPosition', {}, undefined],
	['/Arm/Current', {}, undefined],
	['/Drive/DriveSupplyCurrentLimit', {}, 'A'],
	['/Power/ChannelCurrent', {}, 'A'],
	['/Power/BatteryVoltage', {}, 'V'],
	['/Drive/AppliedVoltage', {}, 'V'],
	['/Drive/AppliedVoltageMV', {}, 'mV'],
	['/roboRIO/EpochTimeMicros', {}, 'µs'],
	['/CPU/Temperature', { unit: 'celcius' }, '°C'],
	['/Drive/MotorTempC', {}, '°C'],
	['/Drive/TemperatureF', {}, '°F'],
	['/Drive/ModuleC', {}, undefined],
	['/Drive/CurrentAmps', {}, 'A'],
	['/Drive/AppliedVolts', {}, 'V'],
	['/Drive/TempCelsius', {}, '°C'],
	['/Arm/PositionRotations', {}, 'rot'],
	['/Intake/In', {}, undefined],
	['/Arm/MinPosition', {}, undefined],
	['/Drive/Speed', { unit: 'ft/s' }, 'ft/s'],
	['/Drive/Accel', { unit: 'm/s^2' }, 'm/s²'],
	['/Drive/Speed', { unit: 'furlongs' }, undefined],
])('%s (%o) is in %s', (name, metadata, label) => {
	expect(inferUnit(entry(name, 'double', metadata))?.label).toBe(label);
});

// Numeric IO fields from the drive, launcher, and mechanism examples, grouped by the expected unit.
const ioFields = [
	[
		'rad',
		[
			'drivePositionRad',
			'drivePositionRads',
			'feederPositionRad',
			'intakeLauncherPositionRad',
			'leftPositionRad',
			'rightPositionRad',
			'odometryDrivePositionsRad',
			'positionRad',
			'positionRads',
		],
	],
	[
		'rad/s',
		[
			'driveVelocityRadPerSec',
			'driveVelocityRadsPerSec',
			'feederVelocityRadPerSec',
			'intakeLauncherVelocityRadPerSec',
			'leftVelocityRadPerSec',
			'rightVelocityRadPerSec',
			'turnVelocityRadPerSec',
			'turnVelocityRadsPerSec',
			'yawVelocityRadPerSec',
			'pitchVelocityRadPerSec',
			'rollVelocityRadPerSec',
			'velocityRadsPerSec',
		],
	],
	[
		'V',
		[
			'appliedVoltage',
			'appliedVolts',
			'driveAppliedVolts',
			'feederAppliedVolts',
			'intakeLauncherAppliedVolts',
			'leftAppliedVolts',
			'rightAppliedVolts',
			'turnAppliedVolts',
			'supplyVoltage',
			'voltage',
		],
	],
	[
		'A',
		[
			'driveCurrentAmps',
			'driveSupplyCurrentAmps',
			'driveSupplyCurrentLimit',
			'driveTorqueCurrentAmps',
			'feederCurrentAmps',
			'intakeLauncherCurrentAmps',
			'leftCurrentAmps',
			'rightCurrentAmps',
			'turnCurrentAmps',
			'turnSupplyCurrentAmps',
			'turnTorqueCurrentAmps',
			'supplyCurrentAmps',
			'torqueCurrentAmps',
			'followerSupplyCurrentAmps',
			'follower1SupplyCurrentAmps',
			'follower2SupplyCurrentAmps',
			'follower3SupplyCurrentAmps',
		],
	],
	[
		'°C',
		[
			'tempCelsius',
			'driveTempCelsius',
			'turnTempCelsius',
			'followerTempCelsius',
			'follower1TempCelsius',
			'follower2TempCelsius',
			'follower3TempCelsius',
		],
	],
	['m', ['distanceMeters']],
	['ms', ['solveTimeMS']],
	[
		undefined,
		[
			'odometryTimestamps',
			'odometryYawTimestamps',
			'timestamps',
			'fpgaTime',
			'accelerationX',
			'accelerationY',
			'accelerationZ',
			'driveCharacterizationOutput',
			'driveFeedforward',
			'feedforward',
			'kD',
			'kP',
			'position',
			'reward',
			'velocity',
			'xCoeffs',
			'yCoeffs',
		],
	],
] as const;

for (const [label, names] of ioFields) {
	test.each([...names])('IO field %s', (name) => {
		expect(inferUnit(entry(name, 'double'))?.label).toBe(label);
	});
}

test.each([
	['/Arm/HeightInches', 'in'],
	['/Arm/Height [in]', 'in'],
	['/Arm/Height (m)', 'm'],
	['/Drive/DistanceFeet', 'ft'],
	['/Drive/TravelMillimetres', 'mm'],
	['/Drive/SpeedFtPerSec', 'ft/s'],
	['/Drive/VelocityFeetPerSecond', 'ft/s'],
	['/Drive/speed_mps', 'm/s'],
	['/Drive/SpeedMps', 'm/s'],
	['/Drive/Speed [m/s][2]', 'm/s'],
	['/Drive/SpeedMPS[2]', 'm/s'],
	['/Drive/AccelMetersPerSecSq', 'm/s²'],
	['/Drive/AccelMetersPerSec²', 'm/s²'],
	['/Drive/AccelMPS²', 'm/s²'],
	['/Drive/Accel [MPS²]', 'm/s²'],
	['/Drive/Acceleration (m/s^2)', 'm/s²'],
	['/Shooter/FrontSetpointRadPerSec', 'rad/s'],
	['/Shooter/FlywheelSpeedOffsetRadsPerSec', 'rad/s'],
	['/Shooter/SpinRPS', 'rps'],
	['/Shooter/Spin (RPM)', 'rpm'],
	['/Arm/MeasuredAngleRads', 'rad'],
	['/Arm/AngleRevolutions', 'rot'],
	['/Arm/GoalDegrees', 'deg'],
	['/Arm/Angle (°)', 'deg'],
	['/Logger/FullCycleMS', 'ms'],
	['/Logger/Duration [µs]', 'µs'],
	['/Power/BatteryMaxCurrent', 'A'],
	['/Power/TotalCurrent', 'A'],
	['/Power/TorqueCurrent', 'A'],
	['/Power/BatteryCurrent', 'A'],
	['/Power/Voltage', 'V'],
	['/Power/Voltage [mV]', 'mV'],
	['/Power/SupplyCurrent [mA]', 'mA'],
	['/Drive/MotorTemperatureC', '°C'],
	['/Drive/TempF', '°F'],
	['/Drive/Temperature (°F)', '°F'],
	['/Drive/TempKelvin', 'K'],
])('infers %s as %s', (name, label) => {
	expect(inferUnit(entry(name, 'double'))?.label).toBe(label);
});

test.each([
	'/RPM/Measured',
	'/Drive/VelocityMetersPerSec/Setpoint',
	'/Arm/Degrees/Error',
	'/Intake/InPosition',
	'/Drive/MinSpeed',
	'/Elevator/HeightIn',
	'/Drive/FR/Speed',
	'/Drive/ModuleA',
	'/Drive/ModuleF',
	'/Drive/Temp',
	'/Drive/Temperature',
	'/Power/CurrentLimit',
	'/Power/CurrentFaults',
	'/Power/VoltageEnabled',
	'/Power/BatteryCurrentFault',
	'/Power/Undervoltage',
	'/Drive/ClampsEnabled',
	'/Arm/Gradient',
	'/Drive/Speedometer',
	'/Drive/VelocityMetersPer',
	'/Drive/VelocityMetersPerCycle',
	'/Drive/Samples[2]',
	'/Drive/Speed (m//s)',
	'/Drive/Speed [unknown]',
	'/Drive/SignalNs',
])('does not guess a unit for %s', (name) => {
	expect(inferUnit(entry(name, 'double'))).toBeUndefined();
});

test.each([
	['m', 'm'],
	['in', 'in'],
	['min', 'min'],
	['A', 'A'],
	['V', 'V'],
	['R', 'rot'],
	[' degrees ', 'deg'],
	['DEGREES PER SECOND', 'deg/s'],
	['rotations per minute', 'rot/min'],
	['meters per second squared', 'm/s²'],
	[' MPS ', 'm/s'],
	['mps2', 'm/s²'],
	['µs', 'µs'],
	['microseconds', 'µs'],
	['Celcius', '°C'],
	['fahrenheit', '°F'],
	['N*m', 'N*m'],
	['kg', 'kg'],
	['Hz', 'Hz'],
])('metadata overrides a conflicting name for %s', (unit, label) => {
	for (const metadata of [{ unit }, { properties: { unit } }]) {
		expect(inferUnit(entry('/Drive/Speed (ft/s)', 'double', metadata))?.label).toBe(label);
	}
});

test.each([
	{ unit: null },
	{ unit: 42 },
	{ unit: ' ' },
	{ unit: 'unknown' },
	{ properties: null },
	{ properties: { unit: false } },
	{ properties: { unit: 'invalid' } },
])('falls back to the field name for invalid metadata %o', (metadata) => {
	expect(inferUnit(entry('/Drive/VelocityRadsPerSec', 'double', metadata))?.label).toBe('rad/s');
});

test('direct metadata takes precedence over recorded topic properties and the name', () => {
	const input = entry('/Arm/PositionRotations', 'double', { unit: 'deg', properties: { unit: 'rad' } });
	expect(inferUnit(input)?.label).toBe('deg');
	expect(inferAngleUnit(input)).toBe('degrees');
});

test('units of the same measure convert between each other', () => {
	expect(convertUnit(1, parseUnit('ft')!, parseUnit('in')!)).toBeCloseTo(12);
	expect(convertUnit(60, parseUnit('rpm')!, parseUnit('rot/s')!)).toBeCloseTo(1);
	expect(convertUnit(212, parseUnit('°F')!, parseUnit('°C')!)).toBeCloseTo(100);
});

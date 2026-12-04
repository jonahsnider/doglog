// Apart from `@/timeline/events` so log workers can read Driver Station data too

/**
 * WPILib's and AdvantageKit's Driver Station entries: whether the robot is enabled, in autonomous, in test, and emergency
 * stopped, and AdvantageKit's mode name
 */
export const driverStationEntries = [
	['/DS:enabled', '/DS:autonomous', '/DS:test', '/DS:estop'],
	...['/DriverStation/', '/AdvantageKit/DriverStation/'].map(
		(prefix) =>
			[
				`${prefix}Enabled`,
				`${prefix}Autonomous`,
				`${prefix}Test`,
				`${prefix}EmergencyStop`,
				`${prefix}RobotMode`,
			] as const,
	),
] as const;
/**
 * WPILib 2027's `ControlWord` struct, with `enabled` and `eStop` flags and a `robotMode` enum, logged and in
 * NetworkTables. Also found under `/NT:`, see `findEntry()`.
 */
export const controlWordEntries = ['/DS:controlWord', '/DriverStation/ControlWord'];
export const controlWordModes = { autonomous: 1, utility: 3 };
// Before 2027, live sources have the same flags as a bitfield in NetworkTables
export const controlDataName = '/FMSInfo/FMSControlData';
export const controlBits = { enabled: 0x01, autonomous: 0x02, test: 0x04, estop: 0x08 };
/**
 * Systemcore's own server's control data, under `/Systemcore` in live sessions. Its `control_word` has enabled in bit 0,
 * the robot mode in bits 1-2 (1 autonomous, 2 teleop, 3 utility), and e-stop in bit 3.
 * Not yet checked against a real Systemcore, the name is from WPILib's NetworkTables bridge for Systemcore's services.
 */
export const systemcoreControlDataName = '/Systemcore/Netcomm/Control/ControlData';

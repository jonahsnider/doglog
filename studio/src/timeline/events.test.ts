import { afterEach, expect, test } from 'vite-plus/test';
import { DataSet } from '@/data/data-set';
import { setActiveData } from '@/data/data-store';
import type { Value } from '@/data/samples';
import { getCompressedSpans, getModePeriods } from './events.ts';

afterEach(() => {
	setActiveData(undefined);
});

type ModeSamples = readonly (readonly [number, Value])[];

function addSamples(data: DataSet, name: string, samples: ModeSamples) {
	const type = typeof samples[0]![1];
	const entry = data.addEntry(name, type === 'number' ? 'int64' : type);
	for (const [time, value] of samples) {
		data.addSample(entry, time, value);
	}
}

const enabled = [
	[10, false],
	[30, true],
	[85, false],
] as const;
const autonomous = [
	[20, true],
	[45, false],
] as const;
const utility = [
	[10, false],
	[70, true],
] as const;
const estop = [
	[10, false],
	[85, true],
] as const;
const robotMode = [
	[20, 'AUTONOMOUS'],
	[45, 'TELEOPERATED'],
	[70, 'UTILITY'],
] as const;
const oldFlags = { Enabled: enabled, Autonomous: autonomous, Test: utility, EmergencyStop: estop };
const newFlags = { Enabled: enabled, RobotMode: robotMode, EmergencyStop: estop };
const periods = [
	{ mode: 'disabled', start: 10, end: 30 },
	{ mode: 'auto', start: 30, end: 45 },
	{ mode: 'teleop', start: 45, end: 70 },
	{ mode: 'test', start: 70, end: 85 },
	{ mode: 'estop', start: 85, end: 100 },
];

test('HOOT mode changes take priority over the enable flag', () => {
	const data = new DataSet(() => {});
	addSamples(data, '/RobotEnable', enabled);
	addSamples(data, '/RobotMode', [
		[10, 'Disabled'],
		[31, 'Autonomous'],
		[45, 'Teleop'],
		[70, 'Disabled'],
	]);
	setActiveData(data);

	expect(getModePeriods({ start: 0, end: 100 })).toEqual([
		{ mode: 'disabled', start: 10, end: 31 },
		{ mode: 'auto', start: 31, end: 45 },
		{ mode: 'teleop', start: 45, end: 70 },
		{ mode: 'disabled', start: 70, end: 100 },
	]);
});

test('HOOT enable periods leave the game mode unspecified', () => {
	const data = new DataSet(() => {});
	addSamples(data, '/RobotEnable', enabled);
	setActiveData(data);

	expect(getModePeriods({ start: 0, end: 100 })).toEqual([
		{ mode: 'disabled', start: 10, end: 30 },
		{ mode: 'enabled', start: 30, end: 85 },
		{ mode: 'disabled', start: 85, end: 100 },
	]);
});

test.each<{ prefix: string; fields: Record<string, ModeSamples> }>([
	{ prefix: '/DS:', fields: { enabled, autonomous, test: utility, estop } },
	{ prefix: '/DriverStation/', fields: oldFlags },
	{ prefix: '/AdvantageKit/DriverStation/', fields: newFlags },
	{ prefix: '/NT:/AdvantageKit/DriverStation/', fields: newFlags },
	{ prefix: '/PyKit/DriverStation/', fields: newFlags },
	{ prefix: '/NT:/PyKit/DriverStation/', fields: newFlags },
])('robot mode periods from $prefix', ({ prefix, fields }) => {
	const data = new DataSet(() => {});
	for (const [name, samples] of Object.entries(fields)) {
		addSamples(data, `${prefix}${name}`, samples);
	}
	addSamples(data, '/FMSInfo/FMSControlData', [[0, 1]]);
	addSamples(data, '/RobotMode', [[0, 'Disabled']]);
	setActiveData(data);

	expect(getModePeriods({ start: 0, end: 100 })).toEqual(periods);
});

// WPILib 2027's `ControlWord`, its `robotMode` enum is unknown, autonomous, teleoperated, then utility
test.each(['/DS:controlWord', '/DriverStation/ControlWord', '/NT:/DriverStation/ControlWord'])(
	'robot mode periods from %s',
	(name) => {
		const data = new DataSet(() => {});
		const entry = data.addEntry(name, 'struct:ControlWord');
		for (const [time, mode, isEnabled, eStop] of [
			[10, 0n, false, false],
			[20, 1n, false, false],
			[30, 1n, true, false],
			[45, 2n, true, false],
			[70, 3n, true, false],
			[85, 3n, false, true],
		] as const) {
			data.addSample(entry, time, {
				opModeHash: 0n,
				robotMode: mode,
				enabled: isEnabled,
				eStop,
				fmsAttached: false,
				dsAttached: true,
			});
		}
		addSamples(data, '/FMSInfo/FMSControlData', [[0, 1]]);
		setActiveData(data);

		expect(getModePeriods({ start: 0, end: 100 })).toEqual(periods);
	},
);

/** Systemcore's own control data, as its packed `control_word`: enabled, then the robot mode, then e-stop */
function addSystemcoreControlData(data: DataSet, words: readonly (readonly [number, number])[]) {
	const entry = data.addEntry('/Systemcore/Netcomm/Control/ControlData', 'proto:mrc.proto.ProtobufControlData');
	for (const [time, word] of words) {
		data.addSample(entry, time, { control_word: word, match_time: 0 });
	}
}

test('robot mode periods from Systemcore without robot code', () => {
	const data = new DataSet(() => {});
	addSystemcoreControlData(data, [
		[10, 0b0000],
		// Autonomous, then enabled
		[20, 0b0010],
		[30, 0b0011],
		// Teleop, then utility
		[45, 0b0101],
		[70, 0b0111],
		// E-stopped and disabled
		[85, 0b1110],
	]);
	setActiveData(data);

	expect(getModePeriods({ start: 0, end: 100 })).toEqual(periods);
});

test("robot mode comes from Systemcore while robot code isn't connected", () => {
	const data = new DataSet(() => {});
	// Robot code was last heard in teleop, and crashed at 40
	const controlWord = data.addEntry('/DriverStation/ControlWord', 'struct:ControlWord');
	data.addSample(controlWord, 10, { robotMode: 2n, enabled: true, eStop: false });
	// The robot was disabled while robot code restarted, and robot code is back at 60, before Systemcore says so
	addSystemcoreControlData(data, [
		[10, 0b0101],
		[45, 0b0000],
		[65, 0b0101],
	]);
	data.disconnect(40);
	data.connect(60);
	setActiveData(data);

	expect(getModePeriods({ start: 0, end: 100 })).toEqual([
		{ mode: 'teleop', start: 10, end: 45 },
		{ mode: 'disabled', start: 45, end: 60 },
		{ mode: 'teleop', start: 60, end: 100 },
	]);
});

test('idle time outside the source is not compressed', () => {
	const range = { start: 100_000_000, end: 200_000_000 };
	const gaps = [
		{ start: 0, end: 130_000_000 },
		{ start: 170_000_000, end: 900_000_000 },
		{ start: 950_000_000, end: 990_000_000 },
	];
	expect(getCompressedSpans([], gaps, range)).toEqual([
		{ start: 102_000_000, end: 128_000_000 },
		{ start: 172_000_000, end: 198_000_000 },
	]);
});

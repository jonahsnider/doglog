import { getEntryKind } from '@doglog/dashboards/data/entry-kind';
import { expect, test } from 'vite-plus/test';
import type { Entry } from '@/data/data-store';
import { createSamples, findEntry, type Value } from '@/data/samples';
import { parseLogName, readLogMatch } from './log-names.ts';

function samplesOf(type: string, value: Value) {
	const samples = createSamples(getEntryKind(type));
	samples.push(0, value);
	return samples;
}

test('WPILib logs', () => {
	expect(parseLogName('FRC_20260315_143000.wpilog')).toEqual({
		date: new Date('2026-03-15T14:30:00Z'),
		match: undefined,
	});
	expect(parseLogName('FRC_20260315_143000_CAPH_Q12.wpilog')).toEqual({
		date: new Date('2026-03-15T14:30:00Z'),
		match: { label: 'CAPH Q12', type: 'qualification' },
	});
	expect(parseLogName('FRC_20260315_143000_CAPH_P3.wpilog')?.match).toEqual({
		label: 'CAPH P3',
		type: 'practice',
	});
	expect(parseLogName('FRC_20260315_143000_2026CMPTX_E14.wpilog')?.match).toEqual({
		label: '2026CMPTX E14',
		type: 'elimination',
	});
	expect(parseLogName('FRC_20241110_165657__Q68.wpilog')?.match?.label).toBe('Q68');
	// Ex. a practice match on a practice field
	expect(parseLogName('FRC_20260422_015845__P0.wpilog')?.match).toEqual({
		label: 'P0',
		type: 'practice',
	});
});

test('WPILIB prefix', () => {
	expect(parseLogName('WPILIB_20261118_003735.wpilog')).toEqual({
		date: new Date('2026-11-18T00:37:35Z'),
		match: undefined,
	});
	expect(parseLogName('WPILIB_20261118_003735_CAPH_E4.wpilog')).toEqual({
		date: new Date('2026-11-18T00:37:35Z'),
		match: { label: 'CAPH E4', type: 'elimination' },
	});
});

test('split WPILib logs', () => {
	expect(parseLogName('WPILIB_20270315_143000_CAPH_Q12.2.wpilog')).toEqual({
		date: new Date('2027-03-15T14:30:00Z'),
		match: { label: 'CAPH Q12', type: 'qualification' },
		part: 2,
	});
	expect(parseLogName('WPILIB_20270315_143000.12.wpilog')).toEqual({
		date: new Date('2027-03-15T14:30:00Z'),
		match: undefined,
		part: 12,
	});
});

test('AdvantageKit logs', () => {
	expect(parseLogName('akit_26-03-15_14-30-00.wpilog')).toEqual({
		date: new Date('2026-03-15T14:30:00Z'),
		match: undefined,
	});
	expect(parseLogName('akit_26-03-15_14-30-00_caph_q12.wpilog')?.match).toEqual({
		label: 'CAPH Q12',
		type: 'qualification',
	});
	// Compressed logs
	expect(parseLogName('akit_26-03-15_14-30-00_caph_q12.wpilogxz')?.match).toEqual({
		label: 'CAPH Q12',
		type: 'qualification',
	});
	// The event name is left out when the field doesn't send one
	expect(parseLogName('akit_26-03-15_14-30-00_e4.wpilog')?.match).toEqual({
		label: 'E4',
		type: 'elimination',
	});
	// Connected to the field without a match, ex. at a field test
	expect(parseLogName('akit_26-03-15_14-30-00_caph.wpilog')).toEqual({
		date: new Date('2026-03-15T14:30:00Z'),
		event: 'CAPH',
		match: undefined,
	});
});

test('Phoenix 6 logs', () => {
	expect(parseLogName('rio_2026-11-06_18-39-11.hoot')).toEqual({
		date: new Date('2026-11-06T18:39:11Z'),
		match: undefined,
		canBus: 'roboRIO',
	});
	// From a CANivore, named by its serial number
	expect(parseLogName('FE21E64A394C4853202020500F0D18FF_2026-11-06_18-39-11.hoot')).toEqual({
		date: new Date('2026-11-06T18:39:11Z'),
		match: undefined,
		canBus: 'CANivore',
	});
	expect(parseLogName('mttd_Q51_rio_2026-11-08_01-20-41.hoot')).toEqual({
		date: new Date('2026-11-08T01:20:41Z'),
		match: { label: 'MTTD Q51', type: 'qualification' },
		canBus: 'roboRIO',
	});
	expect(parseLogName('mttd_E3_FE21E64A394C4853202020500F0D18FF_2026-11-08_01-20-41.hoot')).toEqual({
		date: new Date('2026-11-08T01:20:41Z'),
		match: { label: 'MTTD E3', type: 'elimination' },
		canBus: 'CANivore',
	});
});

test('logs that will be renamed once they have a date', () => {
	expect(parseLogName('FRC_TBD_3f2a9c0d1e4b5a6c.wpilog')).toBeUndefined();
	expect(parseLogName('WPILIB_TBD_4b89630e99127056.wpilog')).toBeUndefined();
	expect(parseLogName('akit_3f2a9c0d.wpilog')).toBeUndefined();
});

test('other files', () => {
	expect(parseLogName('FRC_20260315_143000.hoot')).toBeUndefined();
	expect(parseLogName('rio_2026-02-30_18-39-11.hoot')).toBeUndefined();
	expect(parseLogName('match.wpilog')).toBeUndefined();
	expect(parseLogName('FRC_20260230_143000.wpilog')).toBeUndefined();
	expect(parseLogName('WPILIB_20261118_126035.wpilog')).toBeUndefined();
	expect(parseLogName('FRC_20260315_143000_pit-notes.wpilog')).toBeUndefined();
});

/** Look up entries with one latest value each like the app does, ex. `{ '/NT:/FMSInfo/MatchNumber': ['int64', 12] }` */
function entries(values: Record<string, [type: string, value: Value]>) {
	const map = new Map<string, Entry>(
		Object.entries(values).map(([name, [type, value]]) => [
			name,
			{ name, type, kind: getEntryKind(type), samples: samplesOf(type, value), metadata: {} },
		]),
	);
	return (name: string): Entry | undefined => findEntry(map, name);
}

test('Match from Driver Station data', () => {
	expect(
		readLogMatch(
			entries({
				'/NT:/FMSInfo/EventName': ['string', 'caph'],
				'/NT:/FMSInfo/MatchType': ['int64', 2],
				'/NT:/FMSInfo/MatchNumber': ['int64', 12],
			}),
		),
	).toEqual({ label: 'CAPH Q12', type: 'qualification' });
	// AdvantageKit, without an event name
	expect(
		readLogMatch(
			entries({
				'/DriverStation/EventName': ['string', ''],
				'/DriverStation/MatchType': ['int64', 3],
				'/DriverStation/MatchNumber': ['int64', 4],
			}),
		),
	).toEqual({ label: 'E4', type: 'elimination' });
	// Outside of a match
	expect(
		readLogMatch(entries({ '/NT:/FMSInfo/MatchType': ['int64', 0], '/NT:/FMSInfo/MatchNumber': ['int64', 0] })),
	).toBeUndefined();
	expect(readLogMatch(entries({}))).toBeUndefined();
});

test('a log named by its path in storage is read like its file name', () => {
	const name = 'mttd_Q51_rio_2026-11-08_01-20-41.hoot';
	expect(parseLogName(`2026/MTTD/Q51/${name}`)).toEqual(parseLogName(name));
	expect(parseLogName(`/${name}`)?.match?.label).toBe('MTTD Q51');
});

test('repeated compressed downloads keep the original session timestamp', () => {
	const original = parseLogName('WPILIB_20261118_003735.wpilog');
	expect(parseLogName('WPILIB_20261118_003735.wpilog.zst')).toEqual(original);
	expect(parseLogName('WPILIB_20261118_003735.wpilog (1).zst')).toEqual(original);
});

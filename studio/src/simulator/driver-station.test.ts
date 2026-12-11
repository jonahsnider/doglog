import { expect, test } from 'vite-plus/test';
import { driverStationData, readReport, type Requested, running, unknownReport } from '@/simulator/driver-station';

const timings = { auto: 20, delay: 3, teleop: 140 };
const requested: Requested = {
	enabled: true,
	mode: 'practice',
	practiceStart: 0,
	station: 'blue2',
	gameData: 'R',
	opModes: { auto: '7', teleop: '9' },
};

test('2026 reports its mode with one flag per message', () => {
	let report = readReport(unknownReport, { '>enabled': true });
	report = readReport(report, { '>autonomous': false });
	report = readReport(report, { '>test': true });
	expect(report).toMatchObject({ version: 2026, enabled: true, mode: 'test' });
	expect(readReport(report, { '>test': false }).mode).toBe('teleop');
});

test('2027 reports a robot mode with the legacy flags and its OpModes', () => {
	let report = readReport(unknownReport, { '>robotMode': 1, '>autonomous': true, '>test': false });
	report = readReport(report, {
		'<opModes': [
			{ id: '7', name: 'Two piece', group: '', description: '', robotMode: 1 },
			{ id: '9', name: 'Drive', group: '', description: '', robotMode: 2 },
		],
	});
	expect(report).toMatchObject({ version: 2027, mode: 'auto' });
	expect(report.opModes).toEqual([
		{ id: '7', name: 'Two piece', mode: 'auto' },
		{ id: '9', name: 'Drive', mode: 'teleop' },
	]);
});

test('a practice match runs auto, waits disabled, then runs teleop with its time left', () => {
	expect(running(requested, timings, 5000)).toEqual({ enabled: true, mode: 'auto', phase: 'auto', matchTime: 15 });
	expect(running(requested, timings, 21_000)).toMatchObject({ enabled: false, phase: 'delay', matchTime: 2 });
	expect(running(requested, timings, 33_000)).toEqual({
		enabled: true,
		mode: 'teleop',
		phase: 'teleop',
		matchTime: 130,
	});
	expect(running(requested, timings, 200_000)).toMatchObject({ enabled: false, phase: 'done', matchTime: -1 });
	expect(running({ ...requested, enabled: false }, timings, 5000)).toMatchObject({ enabled: false, matchTime: -1 });
});

test("2027 is sent the robot mode and the running mode's OpMode", () => {
	const teleop = running(requested, timings, 33_000);
	expect(driverStationData(2027, teleop, requested)).toMatchObject({
		'>enabled': true,
		'>robotMode': 2,
		'>opMode': '9',
		'>station': 'blue2',
		'>game_data': 'R',
		'>match_time': 130,
		'>new_data': true,
	});
	expect(driverStationData(2026, teleop, requested)).toMatchObject({ '>autonomous': false, '>test': false });
	expect(driverStationData(2026, teleop, requested)).not.toHaveProperty('>robotMode');
});

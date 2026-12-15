import { expect, test } from 'vite-plus/test';
import { logLabel, matchLabel, runMatchLabel } from './format.ts';
import { groupRuns } from './runs.ts';

test('finals keep the event and split part in display labels', () => {
	expect(logLabel('FRC_20250727_235138__E14.wpilogxz')).toBe('F1');
	expect(logLabel('akit_23-03-15_14-30-00_caph_e15.wpilog')).toBe('CAPH F2');
	expect(logLabel('WPILIB_20270315_143000_CAPH_E16.2.wpilog')).toBe('CAPH F3 (part 2)');
	expect(logLabel('mttd_E14_rio_2026-11-08_01-20-41.hoot')).toBe('MTTD F1');
});

test('older, undated and non-finals matches keep their field numbers', () => {
	expect(logLabel('FRC_20220315_143000_CAPH_E14.wpilog')).toBe('CAPH E14');
	expect(matchLabel('E15', undefined)).toBe('E15');
	for (const match of ['E13', 'E17', 'Q14', 'P16', 'E140']) {
		expect(logLabel(`FRC_20260315_143000_CAPH_${match}.wpilog`)).toBe(`CAPH ${match}`);
	}
});

test('finals display labels leave the synced match and folder intact', () => {
	const name = 'FRC_20250727_235138_CAPH_E14.wpilogxz';
	const run = groupRuns([{ name, size: 1, path: `/sync/${name}` }])[0]!;
	expect(runMatchLabel(run)).toBe('CAPH F1');
	expect(run.match).toBe('CAPH E14');
	expect(run.folder).toBe('2025/CAPH/E14');
});

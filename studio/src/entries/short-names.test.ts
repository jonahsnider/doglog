import { expect, test } from 'vite-plus/test';
import { ambiguousSegments, distinctSegments, shortenableSegments, shortenedName } from '@/entries/short-names';

test('names are shortened to the last segments that tell them apart', () => {
	const names = ['/Robot/Drive/Velocity', '/Robot/Arm/Velocity', '/Robot/Arm/Angle'];
	expect(distinctSegments('/Robot/Drive/Velocity', names)).toBe(2);
	expect(distinctSegments('/Robot/Arm/Angle', names)).toBe(1);
	// The same entry bound twice is still shortened
	expect(distinctSegments('/Robot/Arm/Angle', [...names, '/Robot/Arm/Angle'])).toBe(1);
});

test('the segments between the shortened prefix and the distinct ones can be shortened, in order', () => {
	const left = '/Robot/Drive/Modules/FrontLeft/State';
	const names = [left, '/Robot/Drive/Modules/FrontRight/State'];
	expect(shortenableSegments(left, names)).toEqual({ common: '/Robot', segments: ['/Drive', '/Modules'] });
	// Without other names to tell it apart from, only the last segment stays
	expect(shortenableSegments('/NT:/TelemetryDebug/Arm/Mechanism', [])).toEqual({
		common: '',
		segments: ['/NT:', '/TelemetryDebug', '/Arm'],
	});
	expect(shortenableSegments(left, undefined)).toEqual({ common: '/Robot', segments: [] });
});

test.each(['/Telemetry', '/NT:/Telemetry'])('always shortens the %s prefix', (common) => {
	const name = `${common}/Arm/Angle`;
	expect(shortenableSegments(name, undefined)).toEqual({ common, segments: [] });
	expect(shortenableSegments(name, [])).toEqual({ common, segments: ['/Arm'] });
});

test('segments that would shorten the same as another beside them are kept in full', () => {
	const names = ['/Robot/Swerve/Speed', '/Robot/Shooter/Angle', '/Robot/Arm/Angle', '/Other/Swerve/Speed'];
	// `/Robot/Swerve` starts at 6, and `/Robot` doesn't clash with `/Other`
	expect(ambiguousSegments('/Robot/Swerve/Speed', names)).toEqual(new Set([6]));
	expect(ambiguousSegments('/Robot/Arm/Angle', names)).toEqual(new Set());
});

test('hyphenated segments clash only when the letters after the hyphens also match', () => {
	const left = '/Robot/front-left/Speed';
	const right = '/Robot/front-right/Angle';
	const lower = '/Robot/front-lower/Voltage';

	expect(ambiguousSegments(left, [left, right, lower])).toEqual(new Set([6]));
	expect(ambiguousSegments(right, [left, right, lower])).toEqual(new Set());
});

test('each shortened form of a name keeps the first letters of its segments and the segments that clash', () => {
	const left = '/Robot/Drive/Modules/FrontLeft/State';
	const names = [left, '/Robot/Drive/Modules/FrontRight/State'];
	expect([0, 1, 2].map((count) => shortenedName(left, names, count))).toEqual([
		'/R/Drive/Modules/FrontLeft/State',
		'/R/D/Modules/FrontLeft/State',
		'/R/D/M/FrontLeft/State',
	]);
	expect(shortenedName('/DS:joystick0/axes/0', ['/DS:joystick0/axes/0', '/DS:joystick0/axes/1'], 2)).toBe('/DS:0/a/0');
	// `Swerve` would shorten the same as `Shooter` beside it
	const swerve = '/Robot/Swerve/Speed';
	expect(shortenedName(swerve, [swerve, '/Robot/Shooter/Angle'], 1)).toBe('/R/Swerve/Speed');
});

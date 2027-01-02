import { expect, test } from 'vite-plus/test';
import { parseLogName } from '@doglog/logs/names';
import { nativeSourceName } from './native-source-name';

test('logs with the same file name open under different names', () => {
	const open = new Set<string>();
	const add = (fileName: string, teamPath: string | null) => {
		const name = nativeSourceName(fileName, teamPath, open);
		expect(open.has(name)).toBe(false);
		open.add(name);
		return name;
	};
	expect(add('robot.wpilog', '2027/CAPH/Q12/robot.wpilog')).toBe('robot.wpilog');
	expect(add('robot.wpilog', '2027/CAPH/Q13/robot.wpilog')).toBe('2027/CAPH/Q13/robot.wpilog');
	expect(add('robot.wpilog', 'robot.wpilog')).toBe('/robot.wpilog');
	expect(add('robot.wpilog', null)).toBe('On this device/robot.wpilog');
	// Another file moved to a path that's still open
	expect(add('robot.wpilog', '2027/CAPH/Q13/robot.wpilog')).toBe('2/robot.wpilog');
});

test('a log named by its path still shows its match', () => {
	const fileName = 'WPILIB_20270313_231204_CAPH_Q18.wpilog';
	const name = nativeSourceName(fileName, `Misc/${fileName}`, new Set([fileName]));
	expect(parseLogName(name)?.match?.label).toBe('CAPH Q18');
});

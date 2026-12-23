import { expect, test, expectTypeOf } from 'vite-plus/test';
import { defineParser, type LogWriter, type Pose2d } from './parser.ts';

test('detectors must request one unambiguous input', () => {
	const parse = () => {};
	const accept = () => true;
	expect(() => defineParser({ parse, detect: accept, detectPrefix: { bytes: 10, test: accept } })).toThrow('either');
	for (const bytes of [0, -1, Infinity, 1.5, 1024 * 1024 + 1]) {
		expect(() => defineParser({ parse, detectPrefix: { bytes, test: accept } })).toThrow('positive integer');
	}
});

test('entry declarations constrain sample values', () => {
	const flag = (log: LogWriter) => log.createEntry('/Enabled', 'boolean');
	expectTypeOf<ReturnType<typeof flag>['append']>().parameters.toEqualTypeOf<[number, boolean]>();
});

test('known structures retain their field types in individual and array entries', () => {
	const declare = (log: LogWriter) => {
		log.setRecordingDetails({ start: '2026-03-14T12:00:00-07:00', team: 581 });
		log.registerStruct('Motor', 'double temperature;');
		log.createEntry('/Motor', 'struct:Motor').append(0, { temperature: 30 });
		const pose = log.createEntry('/Pose', 'struct:Pose2d');
		const poses = log.createEntry('/Path', 'struct:Pose2d[]');
		const value = { translation: { x: 1, y: 2 }, rotation: { value: 0 } };
		pose.append(0, value);
		poses.append(0, [value]);
		// @ts-expect-error A pose needs a rotation.
		pose.append(0, { translation: value.translation });
		// @ts-expect-error Every element must be a pose.
		poses.append(0, [{ x: 0 }]);
		return poses;
	};
	expectTypeOf<ReturnType<typeof declare>['append']>().parameters.toEqualTypeOf<[number, readonly Pose2d[]]>();
});

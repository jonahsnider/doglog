import { expect, test } from 'vite-plus/test';
import targets from '../test-fixtures/robot-targets.json';
import { getRobotHost } from './robot-target.ts';

test.each(Object.entries(targets.valid))('%j connects to %s', (target, host) => {
	expect(getRobotHost(target)).toBe(host);
});

test.each(targets.invalid)('%j has no host', (target) => {
	expect(getRobotHost(target)).toBeUndefined();
});

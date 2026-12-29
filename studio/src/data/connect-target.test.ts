import { expect, test } from 'vite-plus/test';
import { isSourceTarget, showConnectInAddMenu } from './connect-target';

test('Connect keeps a watched session unless another target is reachable', () => {
	const live = { type: 'live', host: 'simulator:one:physics', status: 'connected' } as const;
	expect(isSourceTarget(live, undefined, 'localhost')).toBe(true);
	expect(isSourceTarget(live, 'robot', 'localhost')).toBe(false);
	expect(isSourceTarget(live, 'simulator', 'localhost')).toBe(false);
	expect(showConnectInAddMenu(live)).toBe(false);
	expect(showConnectInAddMenu({ ...live, status: 'disconnected' })).toBe(true);
});

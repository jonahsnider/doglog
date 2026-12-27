import { expect, test, vi } from 'vite-plus/test';
import { authorizationGrace, chooseProvider } from './lease';

test('a busy third provider gets a turn when both idle peers fail', () => {
	const providers = [
		{ id: 'A', name: 'A', version: 1, load: 0 },
		{ id: 'B', name: 'B', version: 1, load: 0 },
		{ id: 'C', name: 'C', version: 1, load: 5 },
		{ id: 'D', name: 'D', version: 2, load: 0 },
	];
	const failed = new Set<string>();
	for (const expected of ['A', 'B', 'C', 'A']) {
		const next = chooseProvider(providers, failed);
		expect(next?.id).toBe(expected);
		failed.add(expected);
	}
});

test('flapping sockets and late heartbeats cannot extend the Cloud grace period', ({ onTestFinished }) => {
	vi.useFakeTimers();
	onTestFinished(() => {
		vi.useRealTimers();
	});
	const expired = vi.fn<() => void>();
	const lease = authorizationGrace(expired);
	lease.lost();
	vi.advanceTimersByTime(20000);
	const old = lease.heartbeat();
	lease.lost();
	expect(old()).toBe(false);
	vi.advanceTimersByTime(10000);
	expect(expired).toHaveBeenCalledTimes(1);
	lease.lost();
	expect(lease.heartbeat()()).toBe(true);
	vi.advanceTimersByTime(30000);
	expect(expired).toHaveBeenCalledTimes(1);
});

test('tries a laptop first even if the Systemcore has fewer viewers', () => {
	const providers = [
		{ id: 'systemcore:1', name: 'Systemcore', load: 0, version: 1 },
		{ id: 'laptop', name: 'Sam', load: 1, version: 1 },
	];
	expect(chooseProvider(providers, new Set())?.id).toBe('laptop');
	expect(chooseProvider(providers, new Set(['laptop']))?.id).toBe('systemcore:1');
});

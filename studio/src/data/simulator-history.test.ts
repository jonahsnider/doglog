import { expect, test, vi } from 'vite-plus/test';
import { closeLive, startLiveSession } from './source';
import { sourceState } from './source-store';
import { previousSimulators } from './simulator-history';

test('switching back resumes a run, but reusing its name starts a separate history', ({ onTestFinished }) => {
	// oxlint-disable-next-line landmines/no-test-doubles -- Publishing source data needs a browser frame in Node tests
	vi.stubGlobal('requestAnimationFrame', queueMicrotask);
	onTestFinished(() => {
		closeLive();
		vi.unstubAllGlobals();
	});
	const original = 'simulator:one:drive';
	startLiveSession(original);
	const data = sourceState.liveData!;
	data.addSample(data.addEntry('/speed', 'double'), 100_000, 7);
	startLiveSession('simulator:two:drive');
	expect(sourceState.liveData?.entries.has('/speed')).toBe(false);
	expect(previousSimulators()).toMatchObject([{ host: original }]);
	startLiveSession(original);
	expect(sourceState.liveData?.entries.get('/speed')?.samples.values()).toEqual([7]);
	expect(previousSimulators()).toEqual([]);
});

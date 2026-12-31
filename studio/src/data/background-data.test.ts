import { expect, test, vi } from 'vite-plus/test';
import { createDataSet, getTimeRange, setActiveData, subscribeData } from './data-store';

test('a background subscription publishes data even when the browser suspends frames', ({ onTestFinished }) => {
	const page = Object.assign(new EventTarget(), { hidden: false });
	// oxlint-disable landmines/no-test-doubles -- Node has no document visibility or browser frame scheduler
	vi.stubGlobal('document', page);
	vi.stubGlobal('window', globalThis);
	vi.stubGlobal('requestAnimationFrame', () => 0);
	// oxlint-enable landmines/no-test-doubles
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
	const data = createDataSet();
	setActiveData(data);
	const stop = subscribeData(() => {}, true);
	onTestFinished(() => {
		stop();
		setActiveData(undefined);
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});
	const speed = data.addEntry('/speed', 'double');
	data.addSample(speed, 100, 4);
	expect(getTimeRange()).toBeUndefined();
	page.hidden = true;
	page.dispatchEvent(new Event('visibilitychange'));
	expect(getTimeRange()?.end).toBe(100);
	data.addSample(speed, 200, 5);
	vi.runOnlyPendingTimers();
	expect(getTimeRange()?.end).toBe(200);
	stop();
	data.addSample(speed, 300, 6);
	vi.runOnlyPendingTimers();
	expect(getTimeRange()?.end).toBe(200);
});

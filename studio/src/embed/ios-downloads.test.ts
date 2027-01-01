// oxlint-disable landmines/no-test-doubles -- Node has neither a robot connection nor a native WebView.
import { expect, test, vi } from 'vite-plus/test';
import { robotDownloads } from './ios-downloads';

test('manual downloads group split match logs and retain undated files and the largest copy', () => {
	const name = 'WPILIB_20270315_143000_CAPH_Q12.wpilog';
	const part = name.replace('.wpilog', '.2.wpilog');
	const remote = ['FRC_TBD_b4bc.wpilog', 'WPILIB_20270314_100000.wpilog', part, name].map((file) => ({
		name: file,
		path: `/U/logs/${file}`,
		size: 123,
	}));
	remote.push({ name, path: `/home/lvuser/logs/${name}`, size: 456 });
	const { logs } = robotDownloads.plan(remote);
	expect(logs.map((log) => log.name)).toEqual([name, part, remote[1]?.name, remote[0]?.name]);
	expect(logs[0]).toMatchObject({ path: `/home/lvuser/logs/${name}`, size: 456 });
	expect(logs[0]?.dir).toBe('2027/CAPH/Q12');
	expect(logs[1]?.dir).toBe(logs[0]?.dir);
});

test('native downloads group by recording time even when two runs share a local hour', () => {
	const remote = [
		'WPILIB_20261101_083000.wpilog',
		'WPILIB_20261101_093000.wpilog.zst',
		'rio_2026-11-01_09-30-03.hoot',
	].map((name) => ({ name, path: name, size: 10 }));
	const { logs } = robotDownloads.plan(remote);
	expect(logs.map((log) => log.run)).toEqual([
		'2026-11-01T09:30:00.000Z',
		'2026-11-01T09:30:00.000Z',
		'2026-11-01T08:30:00.000Z',
	]);
});

const listeners = vi.hoisted(() => new Map<string, (name: string, type: string, value: number) => void>());
vi.mock('@/nt/client', () => ({
	openNt: () => ({
		subscribe(
			name: string,
			_options: unknown,
			listener: { value: (name: string, type: string, value: number) => void },
		) {
			listeners.set(name, listener.value);
		},
		onConnectedChange: () => undefined,
		close: () => listeners.clear(),
	}),
}));

test('a transfer gets fresh robot status every second and stays paused between match periods', async ({
	onTestFinished,
}) => {
	vi.useFakeTimers();
	const updates: boolean[] = [];
	vi.stubGlobal('webkit', {
		messageHandlers: { robotEnabled: { postMessage: (paused: boolean) => updates.push(paused) } },
	});
	onTestFinished(async () => {
		await robotDownloads.watch('');
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});
	await robotDownloads.watch('robot.local');
	vi.advanceTimersByTime(2000);
	expect(updates).toEqual([false, false, false]);
	const topic = '/FMSInfo/FMSControlData';
	const publish = listeners.get(topic)!;
	publish(topic, 'int', 1);
	expect(updates.at(-1)).toBe(true);
	vi.advanceTimersByTime(1500);
	publish(topic, 'int', 0);
	vi.advanceTimersByTime(9999);
	expect(updates.slice(3).every(Boolean)).toBe(true);
	vi.advanceTimersByTime(1);
	expect(updates.at(-1)).toBe(false);
	await robotDownloads.watch('');
	const count = updates.length;
	vi.advanceTimersByTime(3000);
	expect(updates).toHaveLength(count);
});

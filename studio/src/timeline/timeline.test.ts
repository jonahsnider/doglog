// oxlint-disable landmines/no-test-doubles -- Tests run without a DOM, so they provide the browser globals themselves
import { afterEach, expect, test, vi } from 'vite-plus/test';
import { DataSet } from '@/data/data-set';
import { setActiveData, setVisibleData } from '@/data/data-store';
import { formatDuration, formatTime } from './format-time';
import { registerPlaybackVideo } from './playback-clock';
import { getTimeline, resetTimeline, seek, setPlaybackFps, setSpeed, setVideoRange, togglePlayback } from './timeline';

test.each([
	[42_000, '0.042 s'],
	[1_500_000, '1.50 s'],
	[59_994_000, '59.99 s'],
	[59_995_000, '1:00.00'],
	[65_250_000, '1:05.25'],
	[3_662_123_000, '61:02.12'],
])('formats %i microseconds as %s', (duration, label) => {
	expect(formatDuration(duration)).toBe(label);
});

test.each([
	[5_125_000, '00:05.13'],
	[1_143_107_000, '19:03.11'],
	[3_599_994_000, '59:59.99'],
	[3_599_995_000, '01:00:00.00'],
	[91_245_625_000, '25:20:45.63'],
])('formats %i microseconds as %s in clock style', (duration, label) => {
	expect(formatTime(duration, 0, 'clock')).toBe(label);
});

afterEach(() => {
	setActiveData(undefined);
	resetTimeline(undefined);
	setSpeed(1);
	setPlaybackFps(null);
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

function playbackFrames(): FrameRequestCallback {
	let frame: FrameRequestCallback | undefined;
	vi.useFakeTimers({ toFake: ['performance'] });
	vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
		frame = callback;
		return 1;
	});
	vi.stubGlobal('cancelAnimationFrame', () => undefined);
	return (now) => frame?.(now);
}

test.each([30, 60])('playback at %i fps keeps wall time across skipped frames and power changes', (fps) => {
	const frame = playbackFrames();
	const log = new DataSet(() => {});
	const value = log.addEntry('/Value', 'double');
	log.addSample(value, 0, 0);
	log.addSample(value, 10_000_000, 1);
	setActiveData(log);
	seek(0);
	setPlaybackFps(fps);
	togglePlayback();
	const updates = new Set<number | undefined>();
	for (let i = 1; i <= 144; i++) {
		frame((i * 1000) / 144);
		updates.add(getTimeline().time);
	}
	updates.delete(0);
	expect(updates.size).toBe(fps);
	expect(getTimeline().time).toBeCloseTo(1_000_000);
	setPlaybackFps(null);
	frame(1005);
	expect(getTimeline().time).toBeCloseTo(1_005_000);
	vi.stubGlobal('document', { hidden: true });
	frame(1200);
	expect(getTimeline().time).toBeCloseTo(1_005_000);
	vi.stubGlobal('document', { hidden: false });
	frame(1300);
	expect(getTimeline().time).toBeCloseTo(1_300_000);
});

test('only the displayed clock slows down during playback, and seeks and pauses refresh it immediately', () => {
	const frame = playbackFrames();
	const log = new DataSet(() => {});
	const value = log.addEntry('/Value', 'double');
	log.addSample(value, 0, 0);
	log.addSample(value, 10_000_000, 1);
	setActiveData(log);
	seek(0);
	setSpeed(2);
	togglePlayback();
	const shown = new Set<number | undefined>();
	for (let i = 1; i <= 120; i++) {
		frame((i * 1000) / 120);
		shown.add(getTimeline().clockTime);
	}
	shown.delete(0);
	expect(shown.size).toBe(30);
	expect(getTimeline().time).toBeCloseTo(2_000_000);
	seek(3_000_000);
	expect(getTimeline().clockTime).toBe(3_000_000);
	frame(1010);
	expect(getTimeline()).toMatchObject({ time: 3_020_000, clockTime: 3_000_000 });
	togglePlayback();
	expect(getTimeline().clockTime).toBe(3_020_000);
});

test('playback reports the compressed rate up to the span end and previews exports at 1x', () => {
	const frame = playbackFrames();
	const log = new DataSet(() => {});
	const enabled = log.addEntry('/DS:enabled', 'boolean');
	log.addSample(enabled, 0, false);
	log.addSample(enabled, 34_000_000, true);
	log.addSample(enabled, 50_000_000, true);
	setActiveData(log);
	setSpeed(2);

	// Removing the two-second margins leaves an idle span of 30 seconds played in 1.5 seconds.
	seek(31_000_000);
	togglePlayback();
	const { seekRevision } = getTimeline();
	expect(getTimeline().playbackRate).toBe(20);
	frame(100);
	expect(getTimeline()).toMatchObject({ time: 32_000_000, playbackRate: 2, seekRevision });
	frame(200);
	expect(getTimeline().time).toBe(32_200_000);
	seek(33_000_000);
	expect(getTimeline()).toMatchObject({ time: 33_000_000, playback: 'playing', seekRevision: seekRevision + 1 });

	setVideoRange({ start: 3_000_000, end: 40_000_000 }, { time: 4_000_000, playback: 'playing' });
	expect(getTimeline().playbackRate).toBe(1);
	frame(300);
	expect(getTimeline().time).toBe(4_100_000);
});

test('one local video drives only the part of log playback it can show', ({ onTestFinished }) => {
	const frame = playbackFrames();
	const log = new DataSet(() => {});
	const enabled = log.addEntry('/DS:enabled', 'boolean');
	log.addSample(enabled, 5_000_000, true);
	log.addSample(enabled, 15_000_000, false);
	log.addSample(enabled, 45_000_000, true);
	log.addSample(enabled, 63_000_000, true);
	setActiveData(log);
	let shown: number | null = null;
	onTestFinished(
		registerPlaybackVideo({ range: { start: 2_000_000, end: 46_000_000 }, maxRate: 8, read: () => shown }),
	);

	seek(9_000_000);
	togglePlayback();
	frame(500);
	expect(getTimeline().time).toBe(9_000_000);
	shown = 4_037_000;
	frame(600);
	expect(getTimeline().time).toBe(9_037_000);
	frame(1_000);
	expect(getTimeline().time).toBe(9_037_000);

	const removeSecondVideo = registerPlaybackVideo(undefined);
	onTestFinished(removeSecondVideo);
	frame(1_100);
	expect(getTimeline().time).toBe(9_137_000);
	removeSecondVideo();
	frame(1_200);
	// The next presented frame crosses into the disabled span, but must not skip compressed time.
	shown = 12_057_000;
	frame(1_300);
	expect(getTimeline().time).toBe(17_000_000);
	frame(2_800);
	expect(getTimeline().time).toBe(43_000_000);

	shown = 46_000_000;
	frame(2_900);
	expect(getTimeline().time).toBe(51_000_000);
	frame(3_000);
	expect(getTimeline().time).toBe(51_100_000);

	setVideoRange({ start: 8_000_000, end: 30_000_000 }, { time: 9_000_000, playback: 'playing' });
	frame(3_100);
	expect(getTimeline().time).toBe(9_100_000);
});

test('the cursor moves into the time range when a source is closed', () => {
	const long = new DataSet(() => {});
	long.extendTimeRange(10_000_000, 600_000_000);
	const short = new DataSet(() => {});
	short.extendTimeRange(20_000_000, 120_000_000);

	setVisibleData([long, short]);
	seek(500_000_000);
	setVisibleData([short]);
	expect(getTimeline().time).toBe(120_000_000);

	setVisibleData([long, short]);
	seek(15_000_000);
	setVisibleData([short]);
	expect(getTimeline().time).toBe(20_000_000);
});

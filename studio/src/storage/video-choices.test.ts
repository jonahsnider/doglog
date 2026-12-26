import { expect, test } from 'vite-plus/test';
import type { Run } from '@/sync/runs';
import { cameraFromName, recordingStart } from './format';
import { runAt, runOption, suggestRun, videoOffset, videoPath, unsorted } from './video-choices';

function run(folder: string, start: number): Run {
	return {
		folder,
		start,
		duration: 60,
		kind: 'other',
		match: undefined,
		event: undefined,
		logs: [{ name: 'practice.wpilog', size: 10 }],
		videos: [],
	};
}

test('screen recordings use the local capture time without including it in the camera name', () => {
	const name = 'Screen Recording 2026-12-25 at 9.07.27 PM.mov';
	expect(cameraFromName(name)).toBe('Screen Recording');
	expect(recordingStart(name)).toBe(new Date(2026, 11, 25, 21, 7, 27).getTime());
	expect(recordingStart('Side 2026-02-30 at 12.00.00 AM.mov')).toBeUndefined();
	expect(recordingStart('front-2.mp4')).toBeUndefined();
	expect(cameraFromName('front-2.mp4')).toBe('Front 2');
});

test('suggests the closest active run but not expired or undated runs', () => {
	const options = [run('unknown', 0), run('first', 1000), run('second', 30000)].map((item) => runOption(item));
	expect(runAt(options, 500)).toBeUndefined();
	expect(runAt(options, 30000)).toBe(options[2]);
	expect(runAt(options, 90000)).toBeUndefined();
});

test('groups existing recording defaults without renaming custom cameras', () => {
	const item = run('practice', 1000);
	const file = 'Unsorted/Screen Recording 2026-12-25 at 9.07.27 PM.mov';
	item.videos.push(
		{ file, camera: 'Screen Recording 2026 12 25 at 9.07.27 PM', offset: 0 },
		{ file, camera: 'Screen Recording 2026-12-25 at 9.07.27 PM.mov', offset: 0 },
		{ file, camera: 'Recording', offset: 0 },
	);
	expect(runOption(item).cameras).toBe('Screen Recording (2), Recording');
});

test('groups repeated cameras in first appearance order', () => {
	const item = run('practice', 1000);
	item.videos = ['Luma', 'Front', 'Luma'].map((camera) => ({ camera, offset: 0 }));
	expect(runOption(item).cameras).toBe('Luma (2), Front');
});

test('matches the greatest recording overlap even when other cameras already cover that run', () => {
	const first = run('first', 1000);
	const next = run('next', 61000);
	next.videos.push({ camera: 'Stands', offset: 0 });
	expect(suggestRun([first, next], 59000, 110000)).toBe(next);
	expect(suggestRun([first, next], 121000, 150000)).toBeUndefined();
});

test('an undated log at the storage root is named and searchable', () => {
	const option = runOption(run('', 0));
	expect(option.label).toContain('practice.wpilog');
	expect(option.search).toContain('practice.wpilog');
});

test('unsorted videos use the recording day even when the recording crosses midnight', () => {
	const file = { name: 'clip.mp4', localPath: '/clip.mp4', modified: new Date(2026, 11, 2, 0, 1).getTime(), size: 1 };
	const choice = { run: unsorted, camera: 'Stands', start: new Date(2026, 11, 1, 23, 59).getTime() };
	expect(videoPath(file, choice, undefined)).toBe('2026/2026-12-01/Unsorted/clip.mp4');
	expect(videoPath(file, { ...choice, start: undefined }, undefined)).toBe('2026/2026-12-02/Unsorted/clip.mp4');
});

test('sync needs both the run and video start times', () => {
	expect(videoOffset(run('undated', 0), 100000)).toBe(0);
	expect(videoOffset(run('match', 100000), undefined)).toBe(0);
	expect(videoOffset(run('match', 100000), 103000)).toBe(-3);
});

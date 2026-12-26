import { expect, test } from 'vite-plus/test';
import type { Run } from '@/sync/runs';
import { runOption, suggestRun, videoOffset, videoPath, unsorted } from './video-choices';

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

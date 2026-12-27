import { expect, test } from 'vite-plus/test';
import { runSectionFor } from './run-section';

test('run sections use inclusive local calendar boundaries across a clock change', () => {
	const section = runSectionFor(new Date(2026, 2, 12, 15));
	const daysAgo = (days: number, hour = 0) => section(new Date(2026, 2, 12 - days, hour).getTime());
	expect(daysAgo(0)).toBe('Today');
	expect(daysAgo(1)).toBe('Yesterday');
	expect(daysAgo(2, 23)).toBe('Previous 7 Days');
	expect(daysAgo(7)).toBe('Previous 7 Days');
	expect(daysAgo(8, 23)).toBe('Previous 30 Days');
	expect(daysAgo(30)).toBe('Previous 30 Days');
	expect(daysAgo(31, 23)).toBe(new Date(2026, 1, 9).toLocaleString(undefined, { month: 'long' }));
	expect(daysAgo(-1)).not.toBe('Today');
	expect(section(0)).toBe('No date');
});

test('recent sections span New Year before grouping older runs by year', () => {
	const section = runSectionFor(new Date(2027, 0, 2));
	expect(section(new Date(2026, 11, 31).getTime())).toBe('Previous 7 Days');
	expect(section(new Date(2026, 11, 1).getTime())).toBe('2026');
});

import { expect, test } from 'vite-plus/test';
import { runSectionFor } from './run-section';

test('run sections use inclusive local calendar boundaries across a clock change', () => {
	const section = runSectionFor(new Date(2026, 2, 12, 15));
	const daysAgo = (days: number, hour = 0) => section(new Date(2026, 2, 12 - days, hour).getTime());
	expect(daysAgo(0)).toBe('Today');
	expect(daysAgo(1)).toBe('Yesterday');
	expect(daysAgo(2, 23)).toBe(daysAgo(2));
	expect(daysAgo(2, 23)).not.toBe(daysAgo(3));
	expect(daysAgo(31)).not.toBe(daysAgo(32));
	expect(daysAgo(-1)).not.toBe('Today');
	expect(section(0)).toBe('No date');
});

test('the same calendar date in different years has distinct headings', () => {
	const section = runSectionFor(new Date(2027, 0, 2));
	expect(section(new Date(2026, 11, 31).getTime())).not.toBe(section(new Date(2020, 11, 31).getTime()));
});

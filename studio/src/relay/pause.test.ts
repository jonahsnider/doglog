import { expect, test } from 'vite-plus/test';
import { suggestedResume } from './pause';

test('the suggested pause switches from this evening to tomorrow morning at 6 PM local time', () => {
	expect(suggestedResume(new Date(2026, 11, 31, 17, 59, 59, 999)).until).toBe(new Date(2026, 11, 31, 18).getTime());
	expect(suggestedResume(new Date(2026, 11, 31, 18)).until).toBe(new Date(2027, 0, 1, 8).getTime());
});

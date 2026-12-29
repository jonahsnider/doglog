import { expect, test } from 'vite-plus/test';
import { formatOffset, parseOffset } from './time-offset';

test('typed offsets round trip with either sign', () => {
	expect(parseOffset(formatOffset(71_740_000))).toBe(71_740_000);
	expect(parseOffset(formatOffset(-4_200_000))).toBe(-4_200_000);
	expect(parseOffset('−1:05.5')).toBe(-65_500_000);
	expect(parseOffset('later')).toBeUndefined();
});

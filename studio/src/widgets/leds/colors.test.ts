import { expect, test } from 'vite-plus/test';
import { ledColors } from './colors';

test('normalized colors truncate fractional bytes like Color.toHexString()', () => {
	expect(ledColors('struct:Color', { red: 1, green: 0.5, blue: 0 })).toEqual(['#ff7f00']);
	expect(
		ledColors('struct:Color[]', [
			{ red: 0, green: 0, blue: 1 },
			{ red: 1, green: 0, blue: 0 },
		]),
	).toEqual(['#0000ff', '#ff0000']);
});

test('byte colors keep low intensities and channel order', () => {
	const dim = { red: 1, green: 0, blue: 1 };
	expect(ledColors('struct:Color8Bit', dim)).toEqual(['#010001']);
	expect(ledColors('struct:Color8Bit[]', [dim, { red: 255, green: 128, blue: 15 }])).toEqual(['#010001', '#ff800f']);
});

test('a malformed pixel invalidates the strip without moving later LEDs', () => {
	const valid = { red: 0, green: 0, blue: 0 };
	for (const invalid of [
		{ red: 1 },
		{ ...valid, red: Number.NaN },
		{ ...valid, blue: 256 },
		{ ...valid, green: 0.5 },
	]) {
		expect(ledColors('struct:Color8Bit[]', [valid, invalid, valid])).toBeUndefined();
	}
	expect(ledColors('struct:Color', { ...valid, blue: 1.1 })).toBeUndefined();
	expect(ledColors('string[]', ['#aaBB00', 'red'])).toBeUndefined();
});

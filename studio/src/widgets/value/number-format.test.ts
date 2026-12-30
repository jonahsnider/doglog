import { expect, test } from 'vite-plus/test';
import { createSamples } from '@/data/samples';
import { numberText } from './number-format';

const same = (value: number) => value;

function samplesOf(...values: number[]) {
	const samples = createSamples('number');
	for (const [i, value] of values.entries()) {
		samples.push(i, value);
	}
	return samples;
}

function texts(values: number[], convert = same) {
	const samples = samplesOf(...values);
	return values.map((_, i) => {
		const { text, negative, signed } = numberText(samples, i, convert, undefined);
		return signed && negative ? `-${text}` : text;
	});
}

test.each([
	['pads only to the decimals logged', [1.5, 2, 0], ['1.5', '2.0', '0.0']],
	['whole numbers', [1, 2, 30], ['1', '2', '30']],
	['limits noise', [2.947371, 0.000123457, 1.5], ['2.95', '0.00', '1.50']],
	['small numbers', [0.0038764, 0.001], ['0.00388', '0.00100']],
	['very small numbers', [1.5e-9, 0], ['1.5e-9', '0']],
	['zeros', [0, 0], ['0', '0']],
	['float rounding', [0.1 + 0.2, 0.5], ['0.3', '0.5']],
	['not finite', [Number.NaN, Infinity, 1.5], ['NaN', 'Infinity', '1.5']],
	['no sign on zero', [-0.001, -3.25, 1], ['0.00', '-3.25', '1.00']],
])('%s', (_name, values, expected) => {
	expect(texts(values)).toEqual(expected);
});

test('decimals are counted in the unit shown', () => {
	expect(texts([1, 2], (value) => value / 4)).toEqual(['0.25', '0.50']);
});

test.each([
	[[-1, 2], true],
	[[-1, 0], true],
	[[-1, -2], false],
	[[1, 2], false],
	// Never shown with a minus sign
	[[-0.0001, 2.55], false],
])('room for a sign in %j is %s', (values, signed) => {
	expect(numberText(samplesOf(...values), 0, same, undefined).signed).toBe(signed);
});

test('follows samples added, inserted and removed after the first read', () => {
	const samples = samplesOf(1, 2);
	const first = () => numberText(samples, 0, same, undefined);
	expect(first()).toEqual({ text: '1', negative: false, signed: false });
	samples.push(5, -1.5);
	expect(first()).toEqual({ text: '1.0', negative: false, signed: true });
	samples.push(3, 0.25);
	expect(first().text).toBe('1.00');
	samples.trimBefore(5);
	expect(first()).toEqual({ text: '-1.5', negative: true, signed: false });
});

test('numbers after a live entry starts as NaN keep their decimals', () => {
	const samples = samplesOf(Number.NaN);
	expect(numberText(samples, 0, same, undefined).text).toBe('NaN');
	samples.push(1, 1.25);
	expect(numberText(samples, 1, same, undefined).text).toBe('1.25');
});

test('counts decimals again when the conversion changes', () => {
	const samples = samplesOf(3, 6);
	expect(numberText(samples, 0, same, 'ft to ft').text).toBe('3');
	expect(numberText(samples, 0, (value) => value / 12, 'in to ft').text).toBe('0.25');
});

test('NaN reserves room for a sign only if the rest of the entry does', () => {
	const samples = samplesOf(2.55, -0.0001, Number.NaN);
	expect([0, 1, 2].map((i) => numberText(samples, i, same, undefined).signed)).toEqual([false, false, false]);
});

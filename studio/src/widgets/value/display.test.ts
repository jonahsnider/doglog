// oxlint-disable unicorn/prefer-single-call -- Samples.push takes one timestamp and value per call.
import { expect, test } from 'vite-plus/test';
import { createSamples } from '@/data/samples';
import { displayAt } from './display';

const reset = '\u001B[0m\u001B[2J\u001B[H';
test('line refreshes and raw cursor writes reconstruct the display in either seek direction', () => {
	const samples = createSamples('string');
	samples.push(1, `${reset}Auto : Score\u001B[0m\nDelay : 2 s\u001B[0m\n`);
	samples.push(4, reset);
	samples.push(4, 'Arm status\nReady: \u001B[31mNO \u001B[0m\nTarget: Left');
	samples.push(7, '\u001B[2;8H\u001B[32;1mYES\u001B[0m');
	const at = (time: number) => displayAt(samples, samples.indexAtOrBefore(time));
	const text = (time: number) =>
		at(time)
			.map((run) => run.text)
			.join('');
	expect(text(7)).toBe('Arm status\nReady: YES\nTarget: Left');
	expect(at(7).find((run) => run.text === 'YES')?.style).toMatchObject({
		fontWeight: 'bold',
	});
	expect(at(7).find((run) => run.text === 'YES')?.style.color).toBeDefined();
	expect(text(5)).toBe('Arm status\nReady: NO \nTarget: Left');
	expect(text(1)).toBe('Auto : Score\nDelay : 2 s');
});
test('split escapes, saved cursor, erasure and blank columns', () => {
	const samples = createSamples('string');
	samples.push(1, 'ABCD\rX\u001B[K\u001B[s\u001B[3;');
	displayAt(samples, 0);
	samples.push(2, '4HZ\u001B[uY');
	expect(
		displayAt(samples, 1)
			.map((run) => run.text)
			.join(''),
	).toBe('XY\n\n   Z');
});

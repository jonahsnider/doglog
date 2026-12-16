import { test, expect } from 'vite-plus/test';
import { ansiRuns } from './ansi';

test('selective resets preserve other attributes and plain text offsets', () => {
	const runs = ansiRuns('\u001B[1;3;4;9;31mCAN\u001B[22;24;39m bus\u001B[m ready');
	expect(runs[0]?.style.color).toBeDefined();
	expect(runs[0]?.style).toMatchObject({
		fontWeight: 'bold',
		fontStyle: 'italic',
		textDecorationLine: 'underline line-through',
	});
	expect(runs[1]).toEqual({
		text: ' bus',
		offset: 3,
		style: { fontStyle: 'italic', textDecorationLine: 'line-through' },
	});
	expect(runs[2]).toEqual({ text: ' ready', offset: 7, style: {} });
});

test('extended colors consume their parameters without applying them as styles', () => {
	const runs = ansiRuns('\u001B[38;5;196;48;2;1;3;4mA\u001B[49mB');
	expect(runs[0]?.style).toEqual({ color: '#ff0000', backgroundColor: '#010304' });
	expect(runs[1]?.style).toEqual({ color: '#ff0000' });
});

test('an erase command does not consume message text or hide later formatting', () => {
	const runs = ansiRuns('\u001B[2KMotor timeout \u001B[1mCAN');
	expect(runs.map((run) => run.text).join('')).toBe('Motor timeout CAN');
	expect(runs[1]?.style.fontWeight).toBe('bold');
});

test('named and extended colors can share a sequence', () => {
	const [badge, bright] = ansiRuns('\u001B[37;48;2;0;102;179m AUTO \u001B[92;104mReady');
	expect(badge?.style).toEqual(ansiRuns('\u001B[37m\u001B[48;2;0;102;179m AUTO ')[0]?.style);
	expect(badge?.style.backgroundColor).toBe('#0066b3');
	expect(bright?.style).toEqual(ansiRuns('\u001B[92m\u001B[104mReady')[0]?.style);
});

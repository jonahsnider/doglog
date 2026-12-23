import { expect, test, vi } from 'vite-plus/test';
import parser from './csv/drive.js';
import { defineParser } from '../src/parser.ts';

test('recognizes only the expected CSV header', () => {
	const detector = defineParser(parser).detectPrefix;
	const matches = (text) => detector.test(new TextEncoder().encode(text).slice(0, detector.bytes));
	expect(matches('timestamp,speed\r\n123,4')).toBe(true);
	expect(matches('timestamp,speed\n123,4')).toBe(true);
	expect(matches('timestamp,speedometer\n123,4')).toBe(false);
});

test('streaming and complete files preserve source time across split records', async () => {
	const parts = ['time', 'stamp,speed\r', '\n45.', '12,1.5\r\n46,-2'];
	const append = vi.fn();
	const log = { createEntry: () => ({ append }) };
	await parser.parse(new File(parts, 'drive.csv'), log);
	expect(append.mock.calls).toEqual([
		[45.12, 1.5],
		[46, -2],
	]);
	append.mockClear();
	await parser.parseStream(
		new ReadableStream({
			start(controller) {
				for (const part of parts) controller.enqueue(new TextEncoder().encode(part));
				controller.close();
			},
		}),
		log,
	);
	expect(append.mock.calls).toEqual([
		[45.12, 1.5],
		[46, -2],
	]);
});

test('empty fields are not zero samples', async () => {
	const file = new File(['timestamp,speed\n1,\n'], 'drive.csv');
	await expect(parser.parse(file, { createEntry: () => ({ append: vi.fn() }) })).rejects.toThrow('line 2');
});

import { createAnsiSequenceParser } from 'ansi-sequence-parser';
import type { CSSProperties } from 'react';
import type { Samples } from '@/data/samples';
import { ansiStyle } from '../console/ansi';

export function isDriverDisplay(name: string) {
	return name === '/DS:/Dscomm/Display/AnsiText' || name === '/Dscomm/Display/AnsiText';
}

type Run = { text: string; style: CSSProperties };
const reset = '\u001B[0m\u001B[2J\u001B[H';
// Match the simulation display's bounds even for arbitrary cursor positions in a log.
const rows = 2000;
const columns = 4096;
const clamp = (value: number, size: number) => Math.max(0, Math.min(size - 1, value));

const screens = new WeakMap<
	Samples,
	{ index: number; rewrites: number; write: ReturnType<typeof createDisplay>; runs: Run[] }
>();

// Apply new writes once during playback. On a seek back or rewritten data,
// start at the last full line-mode refresh or raw-mode reset.
export function displayAt(samples: Samples, index: number): Run[] {
	const cached = screens.get(samples);
	const previous = cached && cached.rewrites === samples.rewrites && cached.index <= index ? cached : undefined;
	if (previous?.index === index) {
		return previous.runs;
	}
	const parts: string[] = [];
	let write = previous?.write;
	for (let i = index; i > (previous?.index ?? -1); i--) {
		const value = samples.value(i);
		if (typeof value !== 'string') {
			continue;
		}
		parts.push(value);
		if (value.startsWith(reset)) {
			write = undefined;
			break;
		}
	}
	write ??= createDisplay();
	const runs = write(parts.toReversed().join(''));
	screens.set(samples, { index, rewrites: samples.rewrites, write, runs });
	return runs;
}

function createDisplay() {
	let pending = '';
	const lines: ((Run | undefined)[] | undefined)[] = [];
	let x = 0;
	let y = 0;
	let savedX = 0;
	let savedY = 0;
	function erase(mode: number, screen: boolean) {
		if (screen) {
			if (mode === 2 || mode === 3) {
				lines.length = 0;
				return;
			}
			if (mode === 0) {
				lines.splice(y + 1);
			}
			if (mode === 1) {
				lines.fill(undefined, 0, y);
			}
		}
		const line = lines[y];
		if (!line) {
			return;
		}
		if (mode === 0) {
			line.splice(x);
		}
		if (mode === 1) {
			line.fill(undefined, 0, x + 1);
		}
		if (mode === 2) {
			line.length = 0;
		}
	}
	const parser = createAnsiSequenceParser();
	const tokens =
		// oxlint-disable-next-line no-control-regex -- CSI, OSC, two-byte escapes, controls and printable runs
		/\u001B(?:\[[0-?]*[ -/]*[@-~]?|\][^\u0007\u001B]*(?:\u0007|\u001B\\)?|.?)|[\u0000-\u001F\u007F]|[^\u0000-\u001F\u007F]+/gu;
	return (chunk: string) => {
		const text = pending + chunk;
		pending = '';
		for (const [token] of text.matchAll(tokens)) {
			if (token.startsWith('\u001B')) {
				const command = token.slice(-1);
				if (token === '\u001B' || (token.startsWith('\u001B[') && (token.length === 2 || !/[@-~]/u.test(command)))) {
					pending = token.slice(0, 128);
					continue;
				}
				if (token.startsWith('\u001B]')) {
					continue;
				}
				const [a = 0, b = 0] = token
					.slice(2, -1)
					.split(';')
					.map((v) => Number(v) || 0);
				const n = a || 1;
				switch (command) {
					case 'm':
						parser.parse(token === '\u001B[m' ? '\u001B[0m' : token);
						break;
					case 'c':
						lines.length = 0;
						x = y = savedX = savedY = 0;
						parser.parse('\u001B[0m');
						break;
					case 's':
					case '7':
						savedX = x;
						savedY = y;
						break;
					case 'u':
					case '8':
						x = savedX;
						y = savedY;
						break;
					case 'H':
					case 'f':
						y = clamp(n - 1, rows);
						x = clamp((b || 1) - 1, columns);
						break;
					case 'G':
						x = clamp(n - 1, columns);
						break;
					case 'd':
						y = clamp(n - 1, rows);
						break;
					case 'A':
					case 'F':
						y = clamp(y - n, rows);
						if (command === 'F') {
							x = 0;
						}
						break;
					case 'B':
					case 'E':
						y = clamp(y + n, rows);
						if (command === 'E') {
							x = 0;
						}
						break;
					case 'C':
						x = clamp(x + n, columns);
						break;
					case 'D':
						x = clamp(x - n, columns);
						break;
					case 'J':
					case 'K':
						erase(a, command === 'J');
						break;
				}
			} else if (token === '\n') {
				y = clamp(y + 1, rows);
				x = 0;
			} else if (token === '\r') {
				x = 0;
			} else if (token === '\b') {
				x = Math.max(0, x - 1);
			} else if (token === '\t') {
				x = clamp(x + 8 - (x % 8), columns);
			} else if (token >= ' ' && token !== '\u007F') {
				const line = (lines[y] ??= []);
				for (const part of parser.parse(token)) {
					const style = ansiStyle(part);
					if (part.decorations.has('reverse')) {
						[style.color, style.backgroundColor] = [
							style.backgroundColor ?? 'var(--color-background-body)',
							style.color ?? 'var(--color-text-primary)',
						];
					}
					for (const char of part.value.slice(0, columns - x)) {
						line[x++] = { text: char, style };
					}
				}
			}
		}
		return snapshot(lines);
	};
}

function snapshot(lines: ((Run | undefined)[] | undefined)[]) {
	const runs: Run[] = [];
	const plain = {};
	function append(value: string, style: CSSProperties) {
		const last = runs.at(-1);
		if (last?.style === style) {
			last.text += value;
		} else {
			runs.push({ text: value, style });
		}
	}
	for (const [i, line] of lines.entries()) {
		if (i > 0) {
			append('\n', plain);
		}
		for (const cell of line ?? []) {
			append(cell?.text ?? ' ', cell?.style ?? plain);
		}
	}
	return runs;
}

import { type ParseToken, parseAnsiSequences, createColorPalette } from 'ansi-sequence-parser';
import type { CSSProperties } from 'react';
import { dataColor, shade } from '@/theme/series-palette';

// Keep explicit color pairs stable across themes, e.g. white on blue.
function palette(background: boolean) {
	function color(name: string, bright = false) {
		if (!background && !bright) {
			return `var(--color-text-${name})`;
		}
		const seed = dataColor(name === 'yellow' ? 'yellow-3' : `categorical-${name}`, false);
		return background ? shade(seed, bright ? 75 : 40) : `light-dark(${shade(seed, 45)}, ${shade(seed, 90)})`;
	}
	const gray = dataColor('neutral', false);
	return createColorPalette({
		black: shade(gray, 10, true),
		red: color('red'),
		green: color('green'),
		yellow: color('yellow'),
		blue: color('blue'),
		magenta: color('pink'),
		cyan: color('cyan'),
		white: shade(gray, 85, true),
		brightBlack: shade(gray, 50, true),
		brightRed: color('red', true),
		brightGreen: color('green', true),
		brightYellow: color('yellow', true),
		brightBlue: color('blue', true),
		brightMagenta: color('pink', true),
		brightCyan: color('cyan', true),
		brightWhite: shade(gray, 100, true),
	});
}
const foregrounds = palette(false);
const backgrounds = palette(true);

// oxlint-disable-next-line no-control-regex -- ANSI SGR starts with ESC
const sgr = /\u001B(?:\[[\d;]*m)?/gu;

export function stripAnsi(line: string) {
	return line.includes('\u001B') ? line.replaceAll(sgr, '') : line;
}

export function ansiRuns(message: string) {
	// The parser ignores empty resets and can swallow text up to the next "m" after a non-SGR escape.
	const normalized = message.replaceAll(sgr, (sequence) => {
		if (sequence === '\u001B') {
			return '';
		}
		return sequence === '\u001B[m' ? '\u001B[0m' : sequence;
	});
	let offset = 0;
	return parseAnsiSequences(normalized).map((token) => {
		const run = { text: token.value, offset, style: ansiStyle(token) };
		offset += token.value.length;
		return run;
	});
}
export function ansiStyle({ foreground, background, decorations }: ParseToken) {
	const style: CSSProperties = {};
	if (foreground) {
		style.color = (background ? backgrounds : foregrounds).value(foreground);
	}
	if (background) {
		style.backgroundColor = backgrounds.value(background);
	}
	if (decorations.has('bold')) {
		style.fontWeight = 'bold';
	}
	if (decorations.has('dim')) {
		style.opacity = 0.65;
	}
	if (decorations.has('italic')) {
		style.fontStyle = 'italic';
	}
	const lines = [
		decorations.has('underline') && 'underline',
		decorations.has('strikethrough') && 'line-through',
	].filter(Boolean);
	if (lines.length > 0) {
		style.textDecorationLine = lines.join(' ');
	}
	return style;
}

import { revealItemInDir } from '@tauri-apps/plugin-opener';
import type { ReactNode } from 'react';
import { HighlightedText } from '@/components/highlighted-text';
import { toastManager } from '@/components/toast';
import { ansiRuns } from './ansi';
import { consoleLinks } from './links';
import { type ConsoleMessages, matchRanges } from './messages';

const platform = STUDIO_DESKTOP ? (navigator.userAgent.includes('Windows') ? 'windows' : 'unix') : 'web';

async function reveal(path: string) {
	try {
		await revealItemInDir(path);
	} catch {
		toastManager.add({ type: 'error', title: 'Couldn’t show the file in its folder', description: path });
	}
}

export function MessageText({
	messages,
	index,
	pattern,
}: {
	messages: ConsoleMessages;
	index: number;
	pattern: RegExp | null | undefined;
}) {
	const text = messages.texts[index]!;
	const ranges = pattern ? matchRanges(text, pattern) : undefined;
	const raw = messages.ansi.get(messages.ids[index]!);
	return renderMessage(text, ranges, raw);
}

function renderMessage(text: string, ranges: readonly number[] | undefined, raw: string | undefined) {
	const runs = raw === undefined ? undefined : ansiRuns(raw);

	// A single link can span several colors. Keep search offsets relative to the whole message.
	let runIndex = 0;
	function segment(start: number, end: number) {
		if (!runs) {
			return <HighlightedText key={start} text={text.slice(start, end)} ranges={ranges} offset={start} />;
		}
		const spans: ReactNode[] = [];
		while (runIndex < runs.length) {
			const run = runs[runIndex]!;
			if (run.offset >= end) {
				break;
			}
			const offset = Math.max(start, run.offset);
			const runEnd = run.offset + run.text.length;
			spans.push(
				<span
					key={offset}
					style={run.style}
					data-ansi-background={run.style.backgroundColor !== undefined || undefined}
				>
					<HighlightedText text={text.slice(offset, Math.min(end, runEnd))} ranges={ranges} offset={offset} />
				</span>,
			);
			if (runEnd > end) {
				break;
			}
			runIndex++;
		}
		return spans;
	}

	if (!text.includes('://')) {
		return segment(0, text.length);
	}
	const parts: ReactNode[] = [];
	let last = 0;
	for (const { start, end, href, path } of consoleLinks(text, platform)) {
		if (start > last) {
			parts.push(segment(last, start));
		}
		const label = segment(start, end);
		parts.push(
			!STUDIO_DESKTOP || path === undefined ? (
				<a key={start} href={href} target="_blank" rel="noreferrer" draggable={false}>
					{label}
				</a>
			) : (
				<button key={start} type="button" title="Show in folder" onClick={() => void reveal(path)}>
					{label}
				</button>
			),
		);
		last = end;
	}
	parts.push(segment(last, text.length));
	return parts;
}

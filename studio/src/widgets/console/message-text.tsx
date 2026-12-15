import { HighlightedText } from '@/components/highlighted-text';
import { ansiRuns } from './ansi';
import { type ConsoleMessages, matchRanges } from './messages';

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
	if (raw === undefined) {
		return <HighlightedText text={text} ranges={ranges} />;
	}
	return ansiRuns(raw).map((run) => (
		<span
			key={run.offset}
			style={run.style}
			data-ansi-background={run.style.backgroundColor !== undefined || undefined}
		>
			<HighlightedText text={run.text} ranges={ranges} offset={run.offset} />
		</span>
	));
}

// Values and times that extensions show like the rest of Studio, reading the scope's data and timeline
import * as stylex from '@stylexjs/stylex';
import { useTimeRange, useVisibleEntries } from '@/data/data-store';
import { sourceData, sourceId, useSources, visibleSources } from '@/data/source-store';
import { EntryTypeIcon } from '@/entries/value-marks';
import { EntryValueAt } from '@/entries/entry-value';
import { formatTime } from '@/timeline/format-time';
import { useCursorTime } from '@/timeline/timeline';
import { micros } from './times';
import type { RendererProps } from '../../../../../packages/extension-sdk/src/renderer';

const styles = stylex.create({ time: { fontVariantNumeric: 'tabular-nums' } });

export function EntryIcon({ type }: RendererProps['entryIcon']) {
	return <EntryTypeIcon type={type} />;
}

/** The entry of a visible source, `undefined` once either is gone */
function useSourceEntry(entry: RendererProps['valueDisplay']['entry']) {
	const source = visibleSources(useSources()).find((other) => sourceId(other) === entry?.source);
	const visible = useVisibleEntries(entry && [entry.name]);
	const data = source && sourceData(source);
	return entry && visible.find((other) => other.data === data)?.map.get(entry.name);
}

export function ValueDisplay({ entry, time }: RendererProps['valueDisplay']) {
	const shown = useSourceEntry(entry);
	const cursor = useCursorTime();
	const start = useTimeRange()?.start ?? 0;
	return shown ? (
		<EntryValueAt isFullWidth entry={shown} time={time === undefined ? cursor : start + Math.round(time * micros)} />
	) : (
		'–'
	);
}

export function TimeDisplay({ time }: RendererProps['timeDisplay']) {
	const cursor = useCursorTime();
	const start = useTimeRange()?.start ?? 0;
	const shown = time === undefined ? cursor : start + Math.round(time * micros);
	return <span {...stylex.props(styles.time)}>{shown === undefined ? '–' : formatTime(shown, start)}</span>;
}

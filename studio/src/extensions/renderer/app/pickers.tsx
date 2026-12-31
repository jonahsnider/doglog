// Studio's fields for picking entries, sources, and times, connected to the scope's data
import { HStack } from '@astryxdesign/core/Layout';
import { Slider } from '@astryxdesign/core/Slider';
import { VStack } from '@astryxdesign/core/VStack';
import { useTimeRange, useVisibleEntries } from '@/data/data-store';
import { sourceData, sourceId, useSources, visibleSources } from '@/data/source-store';
import { EntryPicker as EntryNamePicker } from '@/entries/entry-picker';
import { SourcePicker as SourceSelector } from '@/sidebar/source-picker';
import { shortSourceLabel } from '@/sidebar/source-labels';
import { formatTime } from '@/timeline/format-time';
import { TimeRangeField } from '@/timeline/time-range-field';
import { setViewRange, useViewRange } from '@/widgets/graph/view';
import { micros, timestamp } from './times';
import type { RendererProps } from '../../../../../packages/extension-sdk/src/renderer';

type PickedEntry = NonNullable<RendererProps['entryPicker']['value']>;

export function EntryPicker({
	label,
	isLabelHidden = false,
	isDisabled = false,
	value,
	source: only,
	types,
	placeholder = 'Search entries',
	onChange,
}: RendererProps['entryPicker']) {
	const visible = visibleSources(useSources());
	const maps = useVisibleEntries();
	const sources = visible.filter((source) => only === undefined || sourceId(source) === only);
	const allowed = types && new Set(types);
	const picked = new Map<string, PickedEntry>();
	const entries = sources.flatMap((source) => {
		const data = sourceData(source);
		const map = maps.find((other) => other.data === data)?.map;
		return [...(map?.values() ?? [])]
			.filter(({ type, kind }) => (allowed ? allowed.has(type) || allowed.has(kind) : kind !== 'unsupported'))
			.map(({ name, type }) => {
				const entry = { name, source: sourceId(source) };
				const id = JSON.stringify([entry.source, name]);
				picked.set(id, entry);
				return { id, name, type, detail: sources.length > 1 ? shortSourceLabel(source) : undefined };
			});
	});
	return (
		<EntryNamePicker
			label={label}
			isLabelHidden={isLabelHidden}
			isDisabled={isDisabled}
			value={value?.name}
			entries={entries}
			placeholder={placeholder}
			emptyText="No matching entries"
			onChange={(id) => onChange(id === undefined ? undefined : picked.get(id))}
		/>
	);
}

export function SourcePicker(props: RendererProps['sourcePicker']) {
	return <SourceSelector {...props} />;
}

export function TimeRangePicker({
	label,
	isLabelHidden = false,
	isDisabled = false,
	value,
	onChange,
}: RendererProps['timeRangePicker']) {
	const timeline = useTimeRange();
	const view = useViewRange();
	const start = timeline?.start ?? 0;
	const end = timeline?.end ?? start;
	const shown = value ? { start: timestamp(value.start), end: timestamp(value.end) } : (view ?? { start, end });
	const change = (range: { start: number; end: number }) => {
		if (range.end <= range.start) {
			return;
		}
		if (onChange) {
			onChange({ start: (range.start - start) / micros, end: (range.end - start) / micros });
		} else {
			setViewRange(range);
		}
	};
	const disabled = isDisabled || end <= start;
	return (
		<VStack gap={1}>
			<Slider
				label={label}
				isLabelHidden={isLabelHidden}
				width="100%"
				isDisabled={disabled}
				min={0}
				max={Math.max(end - start, 1)}
				step={10_000}
				minStepsBetweenThumbs={1}
				value={[shown.start - start, shown.end - start]}
				formatValue={(time) => formatTime(time, 0)}
				onChange={([from, to]: [number, number]) => change({ start: start + from, end: start + to })}
			/>
			<HStack gap={3} vAlign="center">
				<TimeRangeField
					range={shown}
					start={start}
					isDisabled={disabled}
					onEdgeChange={(edge, time) => change({ ...shown, [edge]: time })}
				/>
			</HStack>
		</VStack>
	);
}

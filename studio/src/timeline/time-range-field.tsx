// The start and end of a time range, typed like the timeline's time
import { HStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import * as stylex from '@stylexjs/stylex';
import type { TimeRange } from '@/data/data-store';
import { formatTime } from '@/timeline/format-time';
import { TimeField } from '@/timeline/time-field';

const styles = stylex.create({ field: { width: 88 } });

export function TimeRangeField({
	range,
	start,
	isDisabled = false,
	onEdgeChange,
}: {
	range: TimeRange;
	/** The timeline's start, which shown and typed times are relative to */
	start: number;
	isDisabled?: boolean;
	onEdgeChange: (edge: 'start' | 'end', time: number) => void;
}) {
	return (['start', 'end'] as const).map((edge) => {
		const label = edge === 'start' ? 'Start' : 'End';
		const text = formatTime(range[edge], start);
		return (
			<HStack key={edge} gap={1.5} vAlign="center">
				<Text type="supporting" color="secondary" aria-hidden>
					{label}
				</Text>
				<div {...stylex.props(styles.field)}>
					<TimeField
						// Starts over with the new time once it changes
						key={text}
						label={label}
						text={text}
						start={start}
						isDisabled={isDisabled}
						onCommit={(time) => {
							if (time !== undefined) {
								onEdgeChange(edge, time);
							}
						}}
					/>
				</div>
			</HStack>
		);
	});
}

import { TuningDetails } from './tuning-markers';
import { schedulerType } from '@doglog/dashboards/widgets/graph/roles';
import {
	colorVars,
	fontWeightVars,
	radiusVars,
	spacingVars,
	typographyVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { use } from 'react';
import { type Entry, useTimeRange } from '@/data/data-store';
import { useSources } from '@/data/source-store';
import { useCaptureFrame } from '@/desktop/capture';
import { WidgetBindingsContext } from '@/entries/drag';
import { modeFills, modeLabels } from '@/timeline/colors';
import { getModePeriods } from '@/timeline/events';
import { useHoverTime } from '@/timeline/hover';
import { formatTime, useCursorTime } from '@/timeline/timeline';
import type { SeriesUnit } from '@/widgets/graph/axis-units';
import { bandDetails, rowSize } from '@/widgets/graph/bands';
import { bandColor, type BandPalette, type ColorAssignments } from '@/widgets/graph/colors';
import { LineValues } from './line-values';
import { type Offset, Popup } from '@/widgets/graph/popup';
import type { BandHover, LineHover, PointerAt } from '@/widgets/graph/tooltip-side';
import { useViewRange } from '@/widgets/graph/view';
import type { WidgetBinding } from '@/widgets/widget-type';

const styles = stylex.create({
	header: {
		display: 'flex',
		alignItems: 'center',
		gap: spacingVars['--spacing-3'],
		marginBottom: spacingVars['--spacing-2'],
		color: colorVars['--color-text-secondary'],
		fontVariantNumeric: 'tabular-nums',
	},
	mode: {
		display: 'flex',
		alignItems: 'center',
		gap: spacingVars['--spacing-1-5'],
	},
	dot: {
		width: 8,
		height: 8,
		borderRadius: radiusVars['--radius-full'],
	},
	source: {
		fontFamily: typographyVars['--font-family-body'],
		color: colorVars['--color-text-secondary'],
	},
	bandValue: {
		display: 'flex',
		alignItems: 'center',
		gap: spacingVars['--spacing-2'],
		fontFamily: typographyVars['--font-family-code'],
		fontWeight: fontWeightVars['--font-weight-medium'],
	},
	commandName: {
		maxWidth: 'min(18rem, 80vw)',
		whiteSpace: 'normal',
		overflowWrap: 'anywhere',
		textWrap: 'balance',
	},
	bandMeta: {
		display: 'flex',
		justifyContent: 'space-between',
		gap: spacingVars['--spacing-3'],
		color: colorVars['--color-text-secondary'],
		fontVariantNumeric: 'tabular-nums',
	},
});

/** The hovered time and the robot's mode then, with the mode's color from the timeline */
function TimeHeader({ time }: { time: number }) {
	const range = useTimeRange();
	if (!range) {
		return undefined;
	}
	const period = getModePeriods(range).findLast((item) => item.start <= time && time <= item.end);
	return (
		<div {...stylex.props(styles.header)}>
			{formatTime(time, range.start)}
			{period && (
				<span {...stylex.props(styles.mode)}>
					<span
						aria-hidden="true"
						{...stylex.props(styles.dot)}
						// Disabled is uncolored on the timeline, so it gets the same gray the timeline's tooltip uses
						style={{ background: modeFills[period.mode] ?? 'var(--color-border-emphasized)' }}
					/>
					{modeLabels[period.mode]}
				</span>
			)}
		</div>
	);
}

/** Shows the hovered band or series values at the pointer, or at the cursor when pinned. */
export function GraphTooltip({
	bandHover,
	bandEntry,
	palette,
	assignments,
	at,
	pinned,
	origin,
	plotted,
	units,
	insets,
}: {
	bandHover: BandHover | undefined;
	bandEntry: Entry | undefined;
	palette: BandPalette;
	assignments: ColorAssignments;
	at: LineHover | undefined;
	pinned: boolean;
	origin: { left: number; top: number; width: number } | undefined;
	plotted: readonly WidgetBinding[];
	units: ReadonlyMap<string, SeriesUnit>;
	insets: { left: number; right: number };
}) {
	const frame = useCaptureFrame();
	const paneId = use(WidgetBindingsContext)?.paneId;
	if (!origin || (frame && !frame.paneIds.has(paneId))) {
		return undefined;
	}
	const offset = { left: origin.left + insets.left, top: origin.top };
	if (bandHover && !frame) {
		return (
			<BandTooltip hover={bandHover} entry={bandEntry} palette={palette} assignments={assignments} offset={offset} />
		);
	}
	if (plotted.length === 0) {
		return undefined;
	}
	if (at && !frame) {
		// Diagonally off the pointer, toward the middle of the graph, so it moves out of the way of what's hovered
		const Tooltip = pinned ? ComparisonTooltip : LineTooltip;
		return (
			<Tooltip
				at={at}
				time={at.time}
				top={at.y + (at.above ? -12 : 12)}
				above={at.above}
				plotted={plotted}
				units={units}
				offset={offset}
			/>
		);
	}
	return pinned ? (
		<PinnedTooltip
			width={origin.width - insets.left - insets.right}
			plotted={plotted}
			units={units}
			offset={offset}
			bounds={frame?.bounds}
		/>
	) : undefined;
}

function ComparisonTooltip(props: LineTooltipProps) {
	const cursor = useCursorTime();
	return <LineTooltip {...props} baseline={cursor === props.time ? undefined : cursor} />;
}

// Step aside while another graph or the timeline is hovered, since that graph shows its own.
function PinnedTooltip({ width, ...props }: Omit<LineTooltipProps, 'at' | 'time' | 'top'> & { width: number }) {
	const cursor = useCursorTime();
	const view = useViewRange();
	const hoveringElsewhere = useHoverTime() !== undefined;
	if (
		(hoveringElsewhere && !props.bounds) ||
		!view ||
		cursor === undefined ||
		cursor < view.start ||
		cursor > view.end
	) {
		return undefined;
	}
	const x = ((cursor - view.start) / (view.end - view.start)) * width;
	return <LineTooltip {...props} at={{ x, width, flip: x > width / 2 }} time={cursor} top={8} />;
}

type LineTooltipProps = {
	at: PointerAt;
	time: number;
	top: number;
	above?: boolean;
	plotted: readonly WidgetBinding[];
	units: ReadonlyMap<string, SeriesUnit>;
	offset: Offset;
	bounds?: DOMRect | undefined;
};

function LineTooltip({
	at,
	time,
	top,
	above,
	plotted,
	units,
	offset,
	bounds,
	baseline,
}: LineTooltipProps & { baseline?: number | undefined }) {
	return (
		<Popup at={at} top={top} above={above} offset={offset} bounds={bounds}>
			<TimeHeader time={time} />
			<TuningDetails time={time} width={at.width} />
			<LineValues plotted={plotted} time={time} baseline={baseline} units={units} />
		</Popup>
	);
}

/** The hovered band's value and time range, or how many times the value changes within the hovered pixel */
function BandTooltip({
	hover,
	entry,
	palette,
	assignments,
	offset,
}: {
	hover: BandHover;
	entry: Entry | undefined;
	palette: BandPalette;
	assignments: ColorAssignments;
	offset: Offset;
}) {
	const range = useTimeRange();
	const sources = useSources();
	if (!entry || !range) {
		return undefined;
	}
	const details = bandDetails(entry, hover, range, sources);
	if (!details) {
		return undefined;
	}
	const color =
		details.value === undefined ? undefined : bandColor(assignments, palette, entry, details.value, 'lookup');
	const above = entry.type === schedulerType && hover.top > 60;
	return (
		<Popup at={hover} above={above} top={above ? hover.top - 4 : hover.top + rowSize(entry) - 2} offset={offset}>
			<TuningDetails time={hover.time} width={hover.width} />
			<div {...stylex.props(styles.bandValue)}>
				{color !== undefined && <span aria-hidden="true" {...stylex.props(styles.dot)} style={{ background: color }} />}
				<span {...stylex.props(details.id !== undefined && styles.commandName)}>
					{details.label}
					{details.id !== undefined && <span {...stylex.props(styles.source)}>&nbsp;#{details.id}</span>}
				</span>
			</div>
			{details.parent !== undefined && <div {...stylex.props(styles.bandMeta)}>Scheduled by #{details.parent}</div>}
			{details.outcome !== undefined && (
				<div {...stylex.props(styles.bandMeta, styles.commandName)}>{details.outcome}</div>
			)}
			<div {...stylex.props(styles.bandMeta)}>
				<span>{details.time}</span>
				{details.duration !== undefined && <span>{details.duration}</span>}
			</div>
		</Popup>
	);
}

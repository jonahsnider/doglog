// oxlint-disable studio/no-manual-memo -- React Compiler skips Scrubber without `compressed`, and doesn't memoize the others on its own
import { commandMenu, extensionCommands } from '@/extensions/commands';
import { useExtensions } from '@/extensions/manager';
import { AppContextMenu } from '@/components/app-context-menu';
import { radiusVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useHotkeys } from '@tanstack/react-hotkeys';
import { type ComponentPropsWithRef, type PointerEvent, useMemo, useRef, useState } from 'react';
import { useIsPresent } from 'motion/react';
import { useEventListener } from 'usehooks-ts';
import { useAnnotations } from './use-annotations';
import { HoverTooltip, ScrubberTooltip, UnreadTooltip } from '@/timeline/timeline-tooltip';
import { setHoverTime } from '@/timeline/hover';
import { EventMarks, GraphMarks, ScrubberPosition } from '@/timeline/timeline-marks';
import { ScrubberBar } from '@/timeline/scrubber-bar';
import { type SourcesRange, useEntries, useGaps } from '@/data/data-store';
import type { UnreadEnd } from '@/data/log-source';
import { settingsStore } from '@/settings';
import { formatTime, getCursorTime, seek, useBarTime } from '@/timeline/timeline';
import { seekHotkeys } from '@/timeline/seek';
import { alertDrawOrder, getAlertSpans, getCompressedSpans, getModePeriods } from '@/timeline/events';
import { getActiveShifts } from '@/timeline/shifts';
import { createTimeScale, shownDuration } from '@/timeline/scale';
import { playheadStyles, scrubberMarker } from './playhead.stylex';
const styles = stylex.create({
	menu: { display: 'flex', flex: 1, height: '100%', minWidth: 0 },
	slider: {
		display: 'flex',
		flex: 1,
		alignItems: 'center',
		height: '100%',
		minWidth: 0,
		paddingInline: spacingVars['--spacing-2'],
		cursor: 'pointer',
		touchAction: 'none',
		userSelect: 'none',
		outline: 'none',
	},
	// `--track-offset` moves the track, and the marks centered on it, away from the alerts above it and the shifts below it
	track: {
		position: 'relative',
		width: '100%',
		height: '1.5rem',
		'--track-offset': '-50%',
	},
	withAnnotations: { '--annotation-offset': '-8px' },
	lowered: { '--track-offset': 'calc(-50% + 0.25rem)' },
	raised: { '--track-offset': 'calc(-50% - 0.25rem)' },
	shift: {
		position: 'absolute',
		bottom: 0,
		height: 6,
		paddingInline: 1,
	},
	shiftFill: {
		width: '100%',
		height: '100%',
		borderRadius: radiusVars['--radius-full'],
		backgroundColor: 'var(--fuel)',
		boxShadow: 'inset 0 0 0 1px var(--fuel-outline)',
	},
});
/** How close (px) the pointer has to be to an alert to show it, so short alerts are easy to hover */
const alertHoverSlop = 4;
/** How far (µs) scrolling one pixel moves the cursor, under a robot loop so each frame can be reached */
const scrollTimePerPixel = 15_000;
/** Pointer position along the track and the track's width (px) */
type Hover = { x: number; width: number };
/** How close (px) the pointer has to be to the start of a section, ex. the start of auto, to snap to it */
const snapDistance = 6;

function TimeSlider({ range, ...props }: ComponentPropsWithRef<'div'> & { range: SourcesRange }) {
	const time = useBarTime(useIsPresent())!;
	return (
		<div
			{...props}
			role="slider"
			tabIndex={0}
			aria-label="Time"
			aria-valuemin={0}
			aria-valuemax={(range.end - range.start) / 1_000_000}
			aria-valuenow={(time - range.start) / 1_000_000}
			aria-valuetext={formatTime(time, range.start)}
		/>
	);
}

export function Scrubber({
	range,
	live,
	showAlerts,
	showShifts,
	compress,
	year,
	unread,
}: {
	range: SourcesRange;
	live: boolean;
	showAlerts: boolean;
	showShifts: boolean;
	compress: boolean;
	/** The year the source is from, hub shifts are only known for 2026 */
	year: number | undefined;
	/** The end of a log's file that couldn't be read, shown after the data for about as long as it would have lasted */
	unread: UnreadEnd | undefined;
}) {
	const slider = useRef<HTMLDivElement>(null!);
	const track = useRef<HTMLDivElement>(null);
	// Hotkeys skip the arrow, Home, and End keys a focused slider uses itself, so they're given to the slider directly
	useHotkeys(seekHotkeys, { target: slider });
	const [pointerFocused, setPointerFocused] = useState(false);
	const [hover, setHover] = useState<Hover>();
	const clearHover = () => {
		setHover(undefined);
		setHoverTime(undefined);
	};
	const entries = useEntries();
	const duration = shownDuration(range, live, unread);

	// The range changes whenever data does
	const periods = getModePeriods(range);
	// Changed in place, gaps are added along with a new range
	const gaps = useGaps();
	const compressed = useMemo(
		() => (compress ? getCompressedSpans(periods, gaps, range) : []),
		[compress, periods, gaps, range],
	);
	const scale = useMemo(() => createTimeScale(range.start, duration, compressed), [range.start, duration, compressed]);
	const { toPercent } = scale;
	const alerts = useMemo(
		() => (showAlerts ? getAlertSpans(entries, range).toSorted(alertDrawOrder) : []),
		[entries, range, showAlerts],
	);

	const annotations = useAnnotations(range);
	const shifts = useMemo(() => (showShifts ? getActiveShifts(periods, year) : []), [showShifts, periods, year]);
	// The track moves away from the alerts above it and the shifts below it, only making room for ones that are shown
	const hasAlerts = alerts.length > 0 || annotations.length > 0;
	const trackOffset = hasAlerts === shifts.length > 0 ? undefined : hasAlerts ? styles.lowered : styles.raised;

	const hoverAt = (event: Pick<PointerEvent, 'clientX'>): Hover => {
		const rect = track.current!.getBoundingClientRect();
		return { x: Math.min(Math.max(event.clientX - rect.left, 0), rect.width), width: rect.width };
	};
	const timeAt = ({ x, width }: Hover) => {
		if (live && x > (toPercent(range.end) / 100) * width) {
			return undefined;
		}
		const pointerPercent = (x / width) * 100;
		const snapPercent = (snapDistance / width) * 100;
		const distance = (start: number) => Math.abs(toPercent(start) - pointerPercent);
		const nearest = periods
			.map((period) => period.start)
			.reduce<number | undefined>(
				(best, start) =>
					distance(start) <= snapPercent && (best === undefined || distance(start) < distance(best)) ? start : best,
				undefined,
			);
		return nearest ?? scale.toTime(pointerPercent);
	};

	/** The tooltip for the pointer `x` px into the track, `undefined` if nothing is known there, ex. before Driver Station data */
	const tooltipAt = (at: Hover, hoverTime: number) => {
		if (unread !== undefined && hoverTime > range.end) {
			return <UnreadTooltip {...unread} after={unread.after + (range.origin - range.start)} />;
		}
		const slopPercent = (alertHoverSlop / at.width) * 100;
		const from = scale.toTime(toPercent(hoverTime) - slopPercent);
		const to = scale.toTime(toPercent(hoverTime) + slopPercent);
		const gap = gaps.find((item) => item.start < hoverTime && hoverTime < item.end);
		// Sections share their boundaries, the later one starts there
		const period = gap ?? periods.findLast((item) => item.start <= hoverTime && hoverTime <= item.end);
		const shift = shifts.findLast((item) => item.start <= hoverTime && hoverTime <= item.end);
		const hovered = alerts
			.filter((alert) => alert.start <= to && from <= alert.end)
			.toSorted((a, b) => a.start - b.start);
		const percent = (100 * at.x) / at.width;
		const hoveredAnnotations = annotations.filter(
			(item) => toPercent(item.start) <= percent + slopPercent && toPercent(item.end) >= percent - slopPercent,
		);
		return period !== undefined || shift !== undefined || hovered.length > 0 || hoveredAnnotations.length > 0 ? (
			<HoverTooltip
				period={period}
				shift={shift}
				compressed={compressed.some((span) => span.start <= hoverTime && hoverTime <= span.end)}
				alerts={hovered}
				annotations={hoveredAnnotations}
				hoverTime={hoverTime}
				start={range.start}
			/>
		) : undefined;
	};
	const hoverTime = hover && timeAt(hover);
	const tooltip = hover && hoverTime !== undefined ? tooltipAt(hover, hoverTime) : undefined;

	// Scrolling moves the cursor a fixed time per pixel, so it's as precise in a long log as a short one,
	// following the fingers whichever way the system scrolls.
	// Natural scrolling inverts the delta, WebKit reports when it does and other browsers rely on the setting.
	// Not passive so it can stop the browser from treating a horizontal swipe as back or forward.
	useEventListener(
		'wheel',
		(event) => {
			const cursor = getCursorTime();
			if (event.deltaX === 0 || cursor === undefined) {
				return;
			}
			event.preventDefault();
			const natural =
				(event as WheelEvent & { webkitDirectionInvertedFromDevice?: boolean }).webkitDirectionInvertedFromDevice ??
				settingsStore.get().naturalScrolling;
			const delta = natural ? -event.deltaX : event.deltaX;
			seek(cursor + delta * scrollTimePerPixel);
		},
		slider,
		{ passive: false },
	);

	const content = (
		<TimeSlider
			ref={slider}
			range={range}
			{...stylex.props(!pointerFocused && scrubberMarker, styles.slider)}
			onBlur={() => setPointerFocused(false)}
			onKeyDown={() => setPointerFocused(false)}
			onPointerDown={(event) => {
				if (event.button === 0) {
					// WebKit starts a text selection when dragging out of the slider despite `select-none`.
					// Preventing that also prevents focusing, so the slider is focused manually.
					event.preventDefault();
					// An already-focused slider can still match :focus-visible after a pointer down.
					setPointerFocused(true);
					event.currentTarget.focus();
					event.currentTarget.setPointerCapture(event.pointerId);
					const start = event.target instanceof HTMLElement ? event.target.dataset['annotationStart'] : undefined;
					seek(start === undefined ? (timeAt(hoverAt(event)) ?? range.end) : Number(start));
				}
			}}
			onPointerMove={(event) => {
				const at = hoverAt(event);
				const pointerTime = timeAt(at);
				setHover(at);
				setHoverTime(pointerTime);
				if (event.currentTarget.hasPointerCapture(event.pointerId)) {
					seek(pointerTime ?? range.end);
				}
			}}
			onPointerLeave={clearHover}
		>
			<div
				ref={track}
				{...stylex.props(
					styles.track,
					trackOffset,
					alerts.length > 0 && annotations.length > 0 && styles.withAnnotations,
				)}
			>
				<EventMarks items={alerts} toPercent={toPercent} />
				<EventMarks items={annotations} toPercent={toPercent} />
				<ScrubberBar
					toPercent={toPercent}
					end={range.end}
					periods={periods}
					gaps={gaps}
					unread={unread !== undefined}
					compressed={compressed}
				/>

				{/* Gaps between shifts mark where they change, ex. the transition shift and shift 1 */}
				{shifts.map((shift) => (
					<div
						key={shift.start}
						{...stylex.props(styles.shift)}
						style={{ left: `${toPercent(shift.start)}%`, width: `${toPercent(shift.end) - toPercent(shift.start)}%` }}
					>
						<div {...stylex.props(styles.shiftFill)} />
					</div>
				))}

				<GraphMarks scale={scale} hoverTime={hoverTime} />

				<ScrubberPosition toPercent={toPercent} kind="playhead" xstyle={playheadStyles.root} />
				<ScrubberTooltip x={hover?.x} content={tooltip} />
			</div>
		</TimeSlider>
	);
	return extensionCommands(useExtensions(), 'timeline').length === 0 ? (
		content
	) : (
		<AppContextMenu
			triggerXstyle={styles.menu}
			onOpenChange={clearHover}
			items={(_, point) => {
				const time = point ? (timeAt(hoverAt(point)) ?? range.end) : (getCursorTime() ?? range.start);
				return commandMenu({ type: 'timeline', time: (time - range.start) / 1e6 });
			}}
		>
			{content}
		</AppContextMenu>
	);
}

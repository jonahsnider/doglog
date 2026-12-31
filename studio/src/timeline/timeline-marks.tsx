import type { AlertSpan } from './events';
import { alertFills } from './colors';
import type { AnnotationSpan } from './annotations';
import { colorVars, radiusVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useIsPresent } from 'motion/react';
import { VideoRange } from '@/timeline/video-range';
import { useHoverTime } from '@/timeline/hover';
import type { TimeScale } from '@/timeline/scale';
import { useBarTime } from '@/timeline/timeline';
import { useZoomedRange } from '@/widgets/graph/view';

const styles = stylex.create({
	event: {
		position: 'absolute',
		top: 0,
		height: 6,
		borderRadius: radiusVars['--radius-full'],
	},

	annotation: { top: 'var(--annotation-offset, 0px)' },
	point: { translate: '-50% 0' },
	playhead: { position: 'absolute', inset: 0, pointerEvents: 'none' },
	zoomed: {
		position: 'absolute',
		insetBlock: 0,
		borderRadius: radiusVars['--radius-inner'],
		backgroundColor: `color-mix(in srgb, ${colorVars['--color-text-primary']} 8%, transparent)`,
		boxShadow: `inset 0 0 0 1px ${colorVars['--color-border-emphasized']}`,
		pointerEvents: 'none',
	},
	hover: {
		position: 'absolute',
		insetBlock: 0,
		width: 1,
		translate: '-50% 0',
		backgroundColor: colorVars['--color-text-secondary'],
	},
});

/** The playhead and filled track can move without rebuilding the tooltip or the track's other marks. */
export function ScrubberPosition({
	toPercent,
	xstyle,
	kind,
}: {
	toPercent: (time: number) => number;
	xstyle: stylex.StyleXStyles;
	kind: 'playhead' | 'played';
}) {
	const time = useBarTime(useIsPresent())!;
	const percent = toPercent(time);
	if (kind === 'played') {
		return <div {...stylex.props(xstyle)} style={{ transform: `scaleX(${percent / 100})` }} />;
	}
	// Percentage translations use the moving element's width, so move a track-sized wrapper.
	return (
		<div {...stylex.props(styles.playhead)} style={{ transform: `translateX(${percent}%)` }}>
			<div {...stylex.props(xstyle)} />
		</div>
	);
}

/**
 * The time range graphs are zoomed to, so it's clear where they are in the whole source, the hovered time: the one
 * the tooltip is about, or the one hovered in a graph, and the range of a video being exported
 */
export function GraphMarks({ scale, hoverTime }: { scale: TimeScale; hoverTime: number | undefined }) {
	const { toPercent } = scale;
	const zoomed = useZoomedRange();
	const graphHover = useHoverTime();
	const hover = hoverTime ?? graphHover;
	const hoverLine = stylex.props(styles.hover);
	return (
		<>
			{zoomed && (
				<div
					{...stylex.props(styles.zoomed)}
					style={{ left: `${toPercent(zoomed.start)}%`, width: `${toPercent(zoomed.end) - toPercent(zoomed.start)}%` }}
				/>
			)}
			{hover !== undefined && (
				<div
					{...hoverLine}
					className={`${hoverLine.className} capture-invisible`}
					style={{ left: `${toPercent(hover)}%` }}
				/>
			)}
			<VideoRange scale={scale} />
		</>
	);
}

export function EventMarks({
	items,
	toPercent,
}: {
	items: readonly (AnnotationSpan | AlertSpan)[];
	toPercent: (time: number) => number;
}) {
	return (
		<>
			{items.map((item) => {
				const alert = 'level' in item;
				return (
					<div
						key={alert ? `${item.start}:${item.level}:${item.text}` : item.id}
						data-annotation-start={alert ? undefined : item.start}
						{...stylex.props(
							styles.event,
							!alert && styles.annotation,
							!alert && item.start === item.end && styles.point,
						)}
						style={{
							left: `${toPercent(item.start)}%`,
							width: `max(0.375rem, ${toPercent(item.end) - toPercent(item.start)}%)`,
							backgroundColor: alert ? alertFills[item.level] : (item.color ?? 'var(--color-accent)'),
						}}
					/>
				);
			})}
		</>
	);
}

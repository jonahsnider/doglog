import PauseIcon from 'lucide-react/icons/pause';
import PlayIcon from 'lucide-react/icons/play';
import TriangleAlertIcon from 'lucide-react/icons/triangle-exclamation-point';
import { useHotkey } from '@tanstack/react-hotkeys';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import { HStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { colorVars, spacingVars, typeScaleVars, typographyVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { AnimatePresence, domAnimation, LazyMotion, m, useIsPresent } from 'motion/react';
import { TooltipLabel } from '@/components/tooltip-label';
import { type TimeRange, useTimeRange } from '@/data/data-store';
import { cancelSaving, exitVideoExport, exportVideo, setVideoRangeEdge, useVideoExport } from '@/desktop/video-export';
import { duration, easing, useMotionTransition } from '@/lib/motion';
import { formatDuration } from '@/timeline/format-time';
import { formatTime, togglePlayback, usePlaying, useVideoRange } from '@/timeline/timeline';
import { ThemedProgressBar } from '@/timeline/themed-progress-bar';
import { TimeField } from '@/timeline/time-field';
import type { Dashboard } from '@/dashboards/dashboards';
import { panes, type PaneNode } from '@doglog/dashboards/panes/layout';
import { pickedOption } from '@doglog/dashboards/widgets/options';
import { parseVideo } from '@/widgets/video/source';
import { widgetOptions } from '@doglog/dashboards/widgets/widget-info';

const styles = stylex.create({
	bar: {
		flexShrink: 0,
		overflow: 'clip',
	},
	toolbar: {
		display: 'flex',
		alignItems: 'center',
		gap: spacingVars['--spacing-3'],
		// Same as the timeline bar above it, which also gives Monte room to ski on the progress bar
		height: '3.5rem',
		paddingInlineStart: spacingVars['--spacing-3'],
		paddingInlineEnd: spacingVars['--spacing-1-5'],
	},
	duration: {
		color: colorVars['--color-text-secondary'],
		fontFamily: typographyVars['--font-family-code'],
		fontSize: typeScaleVars['--text-label-size'],
		lineHeight: typeScaleVars['--text-label-leading'],
		fontVariantNumeric: 'tabular-nums',
	},
	spacer: {
		flex: 1,
	},
	warning: {
		display: 'flex',
		alignItems: 'center',
		gap: spacingVars['--spacing-1-5'],
		minWidth: 0,
		color: colorVars['--color-text-warning'],
		fontSize: typeScaleVars['--text-label-size'],
		lineHeight: typeScaleVars['--text-label-leading'],
	},
	warningIcon: {
		flexShrink: 0,
		width: 16,
		height: 16,
	},
	warningText: {
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
	},
});

/** Whether a layout has a video widget playing a YouTube video, which saved videos show as a thumbnail */
function hasYouTubeVideo(layout: PaneNode | undefined): boolean {
	return (layout ? panes(layout) : []).some(
		({ widget }) =>
			widget?.type === 'video' && parseVideo(pickedOption(widget, widgetOptions.video.video) ?? '')?.kind === 'youtube',
	);
}

/** The video range's start or end, typed like the timeline's time */
function VideoRangeField({
	label,
	edge,
	text,
	start,
}: {
	label: string;
	edge: 'start' | 'end';
	text: string;
	start: number;
}) {
	return (
		<HStack gap={1.5} vAlign="center">
			<Text type="supporting" color="secondary" aria-hidden>
				{label}
			</Text>
			<div style={{ width: 88 }}>
				<TimeField
					label={label}
					text={text}
					start={start}
					onCommit={(time) => {
						if (time !== undefined) {
							setVideoRangeEdge(edge, time);
						}
					}}
				/>
			</div>
		</HStack>
	);
}

/**
 * Video export mode's controls for `dashboard`, under the timeline and outside the video's frame. Slides in with the
 * timeline while video export mode is open.
 */
export function VideoExportBar({ dashboard }: { dashboard: Dashboard }) {
	const videoExport = useVideoExport();
	const videoRange = useVideoRange();
	const range = useTimeRange();
	const paused = !usePlaying();
	// Trades places with the window's timeline both ways, so it leaves as that one arrives, see `TimelineBar`
	const transition = useMotionTransition({ duration: duration.medium, ease: easing.entrance });

	return (
		<LazyMotion features={domAnimation} strict>
			<AnimatePresence initial={false}>
				{videoExport?.dashboardId === dashboard.id && videoRange && range && (
					<m.div
						{...stylex.props(styles.bar)}
						// Like the timeline bar, the panes resize as its fixed-height contents slide past the bottom edge
						// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Makes room for the bar as it slides in
						initial={{ height: 0 }}
						// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Makes room for the bar as it slides in
						animate={{ height: 'auto', transition }}
						// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Returns space to the panes as the bar slides out
						exit={{ height: 0, transition }}
					>
						{/* Its props keep the last range and playback while it slides out, after video export mode restores them */}
						<VideoExportControls
							paused={paused}
							saving={videoExport.saving}
							youTube={hasYouTubeVideo(dashboard.layout)}
							videoRange={videoRange}
							range={range}
						/>
					</m.div>
				)}
			</AnimatePresence>
		</LazyMotion>
	);
}

function VideoExportControls({
	paused,
	saving,
	youTube,
	videoRange,
	range,
}: {
	paused: boolean;
	saving: number | undefined;
	youTube: boolean;
	videoRange: TimeRange;
	range: TimeRange;
}) {
	const present = useIsPresent();
	// Text fields handle Escape themselves
	useHotkey('Escape', () => (saving === undefined ? exitVideoExport() : cancelSaving()), {
		enabled: present,
		ignoreInputs: true,
		conflictBehavior: 'allow',
	});

	const startText = formatTime(videoRange.start, range.start);
	const endText = formatTime(videoRange.end, range.start);

	return (
		<div role="toolbar" aria-label="Export video" inert={!present} {...stylex.props(styles.toolbar)}>
			{saving === undefined ? (
				<>
					{/* Remounted when the range changes, so they show the new times */}
					<VideoRangeField key={`start-${startText}`} label="Start" edge="start" text={startText} start={range.start} />
					<VideoRangeField key={`end-${endText}`} label="End" edge="end" text={endText} start={range.start} />
					<span {...stylex.props(styles.duration)}>{formatDuration(videoRange.end - videoRange.start)} long</span>
					<Tooltip content={<TooltipLabel label={paused ? 'Preview' : 'Pause preview'} shortcut="Space" />}>
						<IconButton
							label={paused ? 'Preview' : 'Pause preview'}
							icon={paused ? <PlayIcon /> : <PauseIcon />}
							variant="ghost"
							onClick={togglePlayback}
						/>
					</Tooltip>
					<div {...stylex.props(styles.spacer)} />
					{youTube && (
						<span {...stylex.props(styles.warning)}>
							<TriangleAlertIcon {...stylex.props(styles.warningIcon)} />
							<span {...stylex.props(styles.warningText)}>YouTube videos are saved as their thumbnail</span>
						</span>
					)}
					<Button label="Cancel" variant="ghost" onClick={() => exitVideoExport()} />
					<Button label="Save video…" variant="primary" onClick={() => void exportVideo()} />
				</>
			) : (
				<>
					<ThemedProgressBar label="Saving video" value={saving} />
					<Button label="Cancel" variant="ghost" onClick={cancelSaving} />
				</>
			)}
		</div>
	);
}

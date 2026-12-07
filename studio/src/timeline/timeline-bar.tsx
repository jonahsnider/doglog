import { useHostControlled } from '@/embed/options';
import { DropdownMenu, DropdownMenuRadioGroup, DropdownMenuRadioItem } from '@astryxdesign/core/DropdownMenu';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import * as stylex from '@stylexjs/stylex';
import ChevronsUpDownIcon from 'lucide-react/icons/chevrons-up-down';
import PauseIcon from 'lucide-react/icons/pause';
import PlayIcon from 'lucide-react/icons/play';
import { type Hotkey, type UseHotkeyDefinition, useHotkeys } from '@tanstack/react-hotkeys';
import { AnimatePresence, domAnimation, LazyMotion, m, useIsPresent } from 'motion/react';
import { type ReactNode, type RefObject, useRef, useState } from 'react';
import { TextMorph } from '@/components/text-morph';
import { CursorTime } from '@/timeline/cursor-time';
import { LogProgress } from '@/timeline/log-progress';
import { TimelineOptions } from '@/timeline/timeline-options';
import { Duration, TimelineTrack } from '@/timeline/timeline-track';
import { TooltipLabel } from '@/components/tooltip-label';
import { type SourcesRange, useTimeRange } from '@/data/data-store';
import { type Source, useSource } from '@/data/source';
import { useCaptureFrame } from '@/desktop/capture';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useSize } from '@/hooks/use-size';
import { useMobileLayout } from '@/lib/mobile-layout';
import { duration, easing, useMotionTransition } from '@/lib/motion';
import {
	changeSpeed,
	playbackSpeeds,
	setSpeed,
	step,
	TimelineCursorContext,
	togglePlayback,
	useTimelineBarState,
} from '@/timeline/timeline';
import { seekHotkeys, skip } from '@/timeline/seek';
import './fade-in.css';

const hotkeys: UseHotkeyDefinition[] = [
	{ hotkey: 'Space', callback: togglePlayback, options: { requireReset: true } },
	...seekHotkeys,
	// Same as YouTube
	{ hotkey: 'J', callback: () => skip(-10) },
	{ hotkey: 'K', callback: togglePlayback, options: { requireReset: true } },
	{ hotkey: 'L', callback: () => skip(10) },
	{ hotkey: ',', callback: () => step(-1) },
	{ hotkey: '.', callback: () => step(1) },
	// YouTube's < and > (Shift+comma and Shift+period on US keyboards) also work, the brackets are shown in the UI
	{ hotkey: '[', callback: () => changeSpeed(-1) },
	{ hotkey: ']', callback: () => changeSpeed(1) },
	{ hotkey: '<', callback: () => changeSpeed(-1) },
	{ hotkey: '>', callback: () => changeSpeed(1) },
];

const styles = stylex.create({
	speed: {
		fontVariantNumeric: 'tabular-nums',
	},
	bar: {
		display: 'flex',
		height: '3.5rem',
		contain: 'strict',
	},
	compactBar: {
		height: '5.5rem',
	},
	controls: {
		display: 'flex',
		flex: 1,
		alignItems: 'center',
		gap: spacingVars['--spacing-1'],
		minWidth: 0,
		paddingInline: spacingVars['--spacing-2'],
	},
	compactControls: {
		flexWrap: 'wrap',
		rowGap: 0,
	},
	// The track's row overlaps the controls' row, so it's still easy to grab but sits closer to them
	stackedBar: {
		height: '5rem',
	},
	stackedTrack: {
		marginBlockEnd: '-0.5rem',
	},
	// Follows the current time, since neither lines up with the track's ends
	stackedDuration: {
		'::before': { content: '"/ "' },
	},
	// Its background reaches the screen's sides, its controls stay out of their safe areas in landscape
	present: {
		flexShrink: 0,
		paddingInline: 'env(safe-area-inset-left) env(safe-area-inset-right)',
		overflow: 'clip',
	},
});

function ControlButton({
	label,
	shortcut,
	icon,
	onClick,
}: {
	label: string;
	shortcut: Hotkey;
	icon: ReactNode;
	onClick: () => void;
}) {
	return (
		<Tooltip content={<TooltipLabel label={label} shortcut={shortcut} />}>
			<IconButton label={label} icon={icon} variant="ghost" className="capture-hidden" onClick={onClick} />
		</Tooltip>
	);
}

function PlayButton({ paused }: { paused: boolean }) {
	return (
		<ControlButton
			label={paused ? 'Play' : 'Pause'}
			shortcut="Space"
			icon={paused ? <PlayIcon /> : <PauseIcon />}
			onClick={togglePlayback}
		/>
	);
}

/** The speed's button, which phones in landscape have in the timeline options instead */
function SpeedMenu({ speed, onOpenChange }: { speed: number; onOpenChange: (open: boolean) => void }) {
	return (
		<Tooltip content={<TooltipLabel label="Playback speed" shortcut={['[', ']']} />}>
			<DropdownMenu
				// A ghost button like its neighbors, since it's rarely used and a bordered select stands out
				button={{
					label: 'Playback speed',
					variant: 'ghost',
					className: 'capture-hidden',
					endContent: <Icon icon={ChevronsUpDownIcon} size="sm" />,
					// Just the number, so it rolls by place value instead of morphing as a word
					children: (
						<span {...stylex.props(styles.speed)}>
							<TextMorph as="span">{speed}</TextMorph>x
						</span>
					),
				}}
				hasChevron={false}
				placement="above"
				onOpenChange={onOpenChange}
			>
				<DropdownMenuRadioGroup
					label="Playback speed"
					value={String(speed)}
					onChange={(value) => setSpeed(Number(value))}
				>
					{playbackSpeeds.map((value) => (
						<DropdownMenuRadioItem key={value} value={String(value)} label={`${value}x`} />
					))}
				</DropdownMenuRadioGroup>
			</DropdownMenu>
		</Tooltip>
	);
}

/**
 * A narrow window on a computer wraps the track onto its own row below the controls. Phones in portrait raise it above
 * them like native players, keeping it off the screen's bottom edge, and short phones in landscape keep one row with the
 * speed in the options menu.
 */
function useBarLayout(bar: RefObject<HTMLElement | null>) {
	const size = useSize(bar);
	const mobile = useMobileLayout();
	const portrait = useMediaQuery('(orientation: portrait)');
	const stacked = mobile && portrait;
	const compact = !mobile && size !== undefined && size.width < 480;
	const wrapped = compact || stacked;
	return {
		mobile,
		compact,
		stacked,
		wrapped,
		speedInMenu: mobile && !stacked,
		barStyle: [styles.bar, wrapped && styles.compactBar, stacked && styles.stackedBar],
		trackStyle: stacked && styles.stackedTrack,
	};
}

function TimelineControls({
	fadeIn,
	range,
	source,
}: {
	fadeIn: boolean;
	range: SourcesRange | undefined;
	source: Source;
}) {
	// Read here rather than in the bar, so a cursor move or Play doesn't re-render the bar's animation around them
	const timeline = useTimelineBarState();
	const present = useIsPresent();
	const { time, playback, speed } = timeline;
	const [speedOpen, setSpeedOpen] = useState(false);
	const [optionsOpen, setOptionsOpen] = useState(false);
	const bar = useRef<HTMLElement>(null);
	const { mobile, compact, stacked, wrapped, speedInMenu, barStyle, trackStyle } = useBarLayout(bar);
	const capture = useCaptureFrame();
	const shortcutsEnabled = present && !speedOpen;

	// Skips keys used by a focused text field, button, or menu, and keys already handled, ex. by a pane divider.
	// The speed and options menus use keys like the arrows and Space themselves, so the shortcuts are off while they're open.
	// An embed's host gets the keys instead when it controls the cursor, see the embedding spec
	const hostControlled = useHostControlled();
	useHotkeys(hotkeys, { ignoreDefaultPrevented: true, enabled: shortcutsEnabled && !optionsOpen && !hostControlled });

	// Ends the controls' row when they wrap, after the track otherwise
	const end = (
		<TimelineOptions
			key="end"
			compact={wrapped}
			speed={speedInMenu ? speed : undefined}
			onOpenChange={setOptionsOpen}
		/>
	);
	// Keyed so it keeps its state when it moves above the controls
	const track = (
		<TimelineTrack
			key="track"
			ownRow={wrapped}
			duration={!mobile}
			range={range}
			source={source}
			timeline={timeline}
			xstyle={trackStyle}
		/>
	);

	return (
		<footer
			ref={bar}
			aria-label="Timeline"
			inert={!present}
			{...stylex.props(barStyle)}
			style={capture?.timelinePadding}
		>
			<div data-fade-in={fadeIn || undefined} {...stylex.props(styles.controls, wrapped && styles.compactControls)}>
				{stacked && track}
				<PlayButton paused={playback === 'paused'} />
				{!speedInMenu && <SpeedMenu speed={speed} onOpenChange={setSpeedOpen} />}

				<TimelineCursorContext value={time}>
					<CursorTime range={range} />
				</TimelineCursorContext>
				{compact && end}
				{!stacked && track}
				{stacked && <Duration range={range} xstyle={styles.stackedDuration} />}
				{!compact && end}
			</div>
		</footer>
	);
}

/** Playback controls and scrubber for the global time cursor, shown while a source is active */
export function TimelineBar() {
	const source = useSource();
	// Pass this in so the exiting controls still show the last range after the source clears it, see
	// `useTimelineBarState()` for the cursor
	const range = useTimeRange();
	const loading = source?.type === 'log' && source.status === 'loading';
	const enter = useMotionTransition({ duration: duration.medium, ease: easing.entrance });
	const exit = useMotionTransition({ duration: duration.exit, ease: easing.exit });
	// Only fade the controls in when they replace the progress, not every time a dashboard is opened
	const [showedProgress, setShowedProgress] = useState(false);
	if (loading && !showedProgress) {
		setShowedProgress(true);
	}

	return (
		<LazyMotion features={domAnimation} strict>
			<AnimatePresence initial={false}>
				{source && (
					<m.div
						// The peeking sidebar stops above it, see `app-sidebar.css`
						data-timeline-bar=""
						{...stylex.props(styles.present)}
						// The panes resize with the bar while its fixed-height contents slide past the bottom edge.
						// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Makes room for the bar as it slides in
						initial={{ height: 0 }}
						// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Makes room for the bar as it slides in
						animate={{ height: 'auto', transition: enter }}
						// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Returns space to the panes as the bar slides out
						exit={{ height: 0, transition: exit }}
					>
						{loading ? (
							<LogProgress id={source.id} fileName={source.fileName} cancelable={source.cancelable} />
						) : (
							<TimelineControls fadeIn={showedProgress} range={range} source={source} />
						)}
					</m.div>
				)}
			</AnimatePresence>
		</LazyMotion>
	);
}

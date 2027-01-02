import { useHostControlled } from '@/embed/options';
import { IconButton } from '@astryxdesign/core/IconButton';
import { spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import * as stylex from '@stylexjs/stylex';
import PauseIcon from 'lucide-react/icons/pause';
import PlayIcon from 'lucide-react/icons/play';
import { type Hotkey, type UseHotkeyDefinition, useHotkeys } from '@tanstack/react-hotkeys';
import { useSelector } from '@tanstack/react-store';
import { AnimatePresence, domAnimation, LazyMotion, m, useIsPresent } from 'motion/react';
import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { CursorTime } from '@/timeline/cursor-time';
import { LogProgress } from '@/timeline/log-progress';
import { morphTrack } from '@/timeline/morph-track';
import { SpeedMenu } from '@/timeline/speed-menu';
import { TimelineOptions } from '@/timeline/timeline-options';
import { Duration, TimelineTrack } from '@/timeline/timeline-track';
import { TooltipLabel } from '@/components/tooltip-label';
import { type SourcesRange, useTimeRange } from '@/data/data-store';
import { restoringLiveStore } from '@/data/restoring-live';
import { type Source, useSource } from '@/data/source';
import { useCaptureFrame } from '@/desktop/capture';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useSize } from '@/hooks/use-size';
import { useMobileLayout } from '@/lib/mobile-layout';
import { duration, easing, useMotionTransition } from '@/lib/motion';
import { changeSpeed, step, togglePlayback, useTimelineBarState } from '@/timeline/timeline';
import { seekHotkeys, skip } from '@/timeline/seek';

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
	bar: {
		display: 'grid',
		height: '3.5rem',
		contain: 'strict',
	},
	compactBar: {
		height: '5.5rem',
	},
	controls: {
		gridArea: '1 / 1',
		display: 'flex',
		alignItems: 'center',
		gap: spacingVars['--spacing-1'],
		minWidth: 0,
		paddingInline: spacingVars['--spacing-2'],
	},
	compactControls: {
		flexWrap: 'wrap',
		rowGap: 0,
	},
	// Rows the size of what's drawn in them, the track's marks and the controls' icons, so the padding and the gap between
	// them are what's seen. The track and buttons overflow their rows to stay easy to grab.
	stackedBar: {
		height: `calc(${spacingVars['--spacing-4']} * 2 + 1.5rem + ${spacingVars['--spacing-2']} + 1rem)`,
	},
	stackedControls: {
		display: 'grid',
		gridTemplateColumns: 'auto auto auto 1fr auto',
		gridTemplateRows: '1.5rem 1rem',
		rowGap: spacingVars['--spacing-2'],
		paddingBlock: spacingVars['--spacing-4'],
	},
	stackedTrack: {
		gridColumn: '1 / -1',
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
		controlsStyle: [styles.controls, wrapped && styles.compactControls, stacked && styles.stackedControls],
		trackStyle: stacked && styles.stackedTrack,
	};
}

function TimelineControls({
	layout,
	fadeIn,
	range,
	source,
}: {
	layout: ReturnType<typeof useBarLayout>;
	fadeIn: boolean;
	range: SourcesRange | undefined;
	source: Source;
}) {
	// Read here rather than in the bar, so a cursor move or Play doesn't re-render the bar's animation around them
	const present = useIsPresent();
	const enter = useMotionTransition({ duration: duration.medium, ease: easing.entrance });
	const timeline = useTimelineBarState(present);
	const { playback, speed, stopped } = timeline;
	const [speedOpen, setSpeedOpen] = useState(false);
	const [optionsOpen, setOptionsOpen] = useState(false);
	const { mobile, compact, stacked, wrapped, speedInMenu, controlsStyle, trackStyle } = layout;
	const capture = useCaptureFrame();
	const capturing = capture !== undefined || timeline.videoRange !== undefined;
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
		<m.div
			initial={fadeIn && { opacity: 0, visibility: 'hidden' }}
			animate={{ opacity: 1, visibility: 'visible', transition: enter }}
			{...stylex.props(controlsStyle)}
		>
			{stacked && track}
			<PlayButton paused={playback === 'paused' || (playback === 'following' && stopped)} />
			{!speedInMenu && <SpeedMenu speed={speed} onOpenChange={setSpeedOpen} />}

			<CursorTime range={range} capturing={capturing} />

			{compact && end}
			{!stacked && track}
			{stacked && <Duration range={range} xstyle={styles.stackedDuration} />}
			{!compact && end}
		</m.div>
	);
}

/** Empty without a `source`, while the live session is being restored */
function TimelineContent({ source, range }: { source: Source | undefined; range: SourcesRange | undefined }) {
	const bar = useRef<HTMLElement>(null);
	const layout = useBarLayout(bar);
	const capture = useCaptureFrame();
	const present = useIsPresent();
	const loading = source?.type === 'log' && source.status === 'loading' && range === undefined;
	// Only fade the controls in when they replace progress or an empty bar.
	const [startedEmpty] = useState(source === undefined);
	const [showedProgress, setShowedProgress] = useState(loading);
	if (loading && !showedProgress) {
		setShowedProgress(true);
	}

	useLayoutEffect(() => {
		if (!loading && showedProgress) {
			return morphTrack(bar.current!);
		}
		return undefined;
	}, [loading, showedProgress]);

	return (
		<footer
			ref={bar}
			aria-label="Timeline"
			inert={!present || source === undefined}
			{...stylex.props(layout.barStyle)}
			style={capture?.timelinePadding}
		>
			<AnimatePresence propagate>
				{loading && <LogProgress id={source.id} fileName={source.fileName} cancelable={source.cancelable} />}
			</AnimatePresence>
			{source && !loading && (
				<TimelineControls layout={layout} fadeIn={showedProgress || startedEmpty} range={range} source={source} />
			)}
		</footer>
	);
}

/**
 * Playback controls and scrubber for the global time cursor, shown while a source is active. Its place is kept while
 * the live session is being restored at launch. Slides out when `hidden`, ex. while video export mode shows its own
 * timeline.
 */
export function TimelineBar({ hidden = false }: { hidden?: boolean }) {
	const source = useSource();
	const restoring = useSelector(restoringLiveStore);
	// Pass this in so the exiting controls still show the last range after the source clears it, see
	// `useTimelineBarState()` for the cursor
	const range = useTimeRange();
	const enter = useMotionTransition({ duration: duration.medium, ease: easing.entrance });
	const exit = useMotionTransition({ duration: duration.exit, ease: easing.exit });

	return (
		<LazyMotion features={domAnimation} strict>
			{/* Tells the exiting bar whether it was hidden, see its `exit` variant */}
			<AnimatePresence initial={false} custom={hidden}>
				{(source !== undefined || restoring) && !hidden && (
					<m.div
						// The peeking sidebar stops above it, see `app-sidebar.css`
						data-timeline-bar=""
						{...stylex.props(styles.present)}
						// The panes resize with the bar while its fixed-height contents slide past the bottom edge.
						// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Makes room for the bar as it slides in
						initial={{ height: 0 }}
						// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Makes room for the bar as it slides in
						animate={{ height: 'auto', transition: enter }}
						variants={{
							// A hidden bar trades places with bars sliding in, so it moves with them and the panes resize smoothly
							// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Returns space to the panes as the bar slides out
							exit: (wasHidden: boolean) => ({ height: 0, transition: wasHidden ? enter : exit }),
						}}
						exit="exit"
					>
						<TimelineContent source={source} range={range} />
					</m.div>
				)}
			</AnimatePresence>
		</LazyMotion>
	);
}

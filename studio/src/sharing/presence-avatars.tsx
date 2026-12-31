import { Avatar } from '@astryxdesign/core/Avatar';
import { AvatarGroup, AvatarGroupOverflow } from '@astryxdesign/core/AvatarGroup';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import fnv1a from '@sindresorhus/fnv1a';
import { spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { AnimatePresence, LazyMotion, domAnimation, m, useIsPresent } from 'motion/react';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { duration, easing, useMotionTransition } from '@/lib/motion';
import { TextMorph } from '@/components/text-morph';
import { type PresentSession, usePresence } from '@/sharing/presence';
import { chartCount } from '@doglog/dashboards/theme/choices';
import { seriesColor } from '@/widgets/series-color';
import './presence-avatars.css';

const styles = stylex.create({
	group: { display: 'flex' },
	item: { display: 'flex', justifyContent: 'center' },
	pane: { marginInlineEnd: spacingVars['--spacing-1'] },
	// Each user's color is a series color, see presence-avatars.css
	color: (color: string) => ({
		backgroundColor: color,
	}),
	count: {
		fontVariantNumeric: 'tabular-nums',
	},
});

const maxShown = 3;

// Widths in pixels of the `xsm` avatars, which overlap each other
const avatarWidth = 24;
const avatarStep = 19;
/** The row's menu button, and the lock beside it, see `--menu-action-space` in sidebar-ui.css */
const menuWidth = 32;
const lockWidth = 24;
/** Enough of a dashboard's name to identify it */
const minNameWidth = 96;

const listFormat = new Intl.ListFormat('en', { type: 'conjunction' });

/** How many avatars to show, with a count of the rest taking the place of any that don't fit */
function shownCount(count: number, room: number): number {
	// One more avatar would take the count's place
	if (count === 1 || (count <= maxShown + 1 && avatarWidth + (count - 1) * avatarStep <= room)) {
		return count;
	}
	// Wider with two digits
	const overflowWidth = count < 10 ? 35 : 42;
	return Math.min(maxShown, Math.max(0, Math.floor((room - overflowWidth) / avatarStep)));
}

function PresenceTooltip({ sessions, children }: { sessions: readonly PresentSession[]; children: ReactNode }) {
	const names = sessions.map((session) => (session.active ? session.name : `${session.name} (inactive)`));
	return <Tooltip content={<span data-presence-tooltip="">{listFormat.format(names)}</span>}>{children}</Tooltip>;
}

function userColor(userId: string): string {
	return seriesColor(Number(fnv1a(userId, { size: 32 }) % BigInt(chartCount)));
}

function PresenceAvatar({ children }: { children: ReactNode }) {
	const present = useIsPresent();
	const enter = useMotionTransition({ duration: duration.fastMax, ease: easing.entrance });
	const exit = useMotionTransition({ duration: duration.exit, ease: easing.exit });
	return (
		<m.div
			inert={!present}
			{...stylex.props(styles.item)}
			// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Slide adjacent avatars into place
			initial={{ width: 0, scale: 0, opacity: 0 }}
			// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Slide adjacent avatars into place
			animate={{ width: 'auto', scale: 1, opacity: 1, transition: enter }}
			// react-doctor-disable-next-line react-doctor/no-layout-property-animation -- Slide adjacent avatars into place
			exit={{ width: 0, scale: 0, opacity: 0, transition: exit }}
		>
			{children}
		</m.div>
	);
}

/** Active sessions use their series color. Inactive sessions keep the default avatar. */
function PresenceAvatars({
	sessions,
	identity,
	room = Infinity,
	xstyle,
	className,
}: {
	sessions: readonly PresentSession[];
	identity: 'userId' | 'sessionId';
	/** Width in pixels the avatars can take up */
	room?: number;
	xstyle?: stylex.StyleXStyles;
	/** Global hooks, ex. `capture-invisible` */
	className?: string;
}) {
	const shown = sessions.slice(0, shownCount(sessions.length, room));
	const hidden = sessions.slice(shown.length);
	const sx = stylex.props(styles.group, xstyle);
	return (
		<LazyMotion features={domAnimation} strict>
			<AnimatePresence initial={false}>
				{sessions.length > 0 && (
					<div {...sx} className={className === undefined ? sx.className : `${sx.className} ${className}`}>
						<AvatarGroup size="xsm">
							<AnimatePresence propagate>
								{shown.map((session) => (
									<PresenceAvatar key={session[identity]}>
										<PresenceTooltip sessions={[session]}>
											<Avatar
												name={session.name}
												data-presence-avatar={session.active}
												tooltip={false}
												xstyle={session.active ? styles.color(userColor(session.userId)) : undefined}
											/>
										</PresenceTooltip>
									</PresenceAvatar>
								))}
								{hidden.length > 0 && (
									<PresenceAvatar key="overflow">
										<PresenceTooltip sessions={hidden}>
											<AvatarGroupOverflow count={hidden.length}>
												<span {...stylex.props(styles.count)}>
													<TextMorph>{`+${hidden.length}`}</TextMorph>
												</span>
											</AvatarGroupOverflow>
										</PresenceTooltip>
									</PresenceAvatar>
								)}
							</AnimatePresence>
						</AvatarGroup>
					</div>
				)}
			</AnimatePresence>
		</LazyMotion>
	);
}

/** Other users whose last interaction in a shared dashboard was with this pane */
export function PanePresence({ dashboardId, paneId }: { dashboardId: string; paneId: string }) {
	const sessions = usePresence(dashboardId).filter((session) => session.paneId === paneId);
	return (
		<PresenceAvatars sessions={sessions} identity="sessionId" xstyle={styles.pane} className="capture-invisible" />
	);
}

/**
 * Other users in a shared dashboard, once each, active if any of their sessions in it is. Follows the dashboard's name in
 * its sidebar row, and collapses to leave room for it.
 */
export function DashboardPresence({ dashboardId, locked }: { dashboardId: string; locked: boolean }) {
	const sessions = usePresence(dashboardId);
	const users = new Map<string, PresentSession>();
	for (const session of sessions) {
		const other = users.get(session.userId);
		if (!other || (session.active && !other.active)) {
			users.set(session.userId, session);
		}
	}

	const ref = useRef<HTMLDivElement>(null!);
	const [room, setRoom] = useState<number>();
	const present = users.size > 0;
	useLayoutEffect(() => {
		const element = ref.current;
		const name = element.previousElementSibling;
		if (!present || !name) {
			return undefined;
		}
		const measure = () => {
			const { width } = element.getBoundingClientRect();
			// Hidden in the rail and while the row shows its shortcut
			if (width > 0) {
				// The name, avatars, and room for the row's controls always add up to the same width. Count the controls as
				// shown, so avatars slide over for them on hover without collapsing under the pointer.
				// oxlint-disable-next-line unicorn/prefer-number-coercion -- Computed padding has a `px` suffix.
				const controls = Number.parseFloat(getComputedStyle(element.parentElement!).paddingInlineEnd);
				const total = width + name.getBoundingClientRect().width + controls;
				const shownControls = locked ? menuWidth + lockWidth : menuWidth;
				setRoom(Math.round(total) - shownControls - Math.min(name.scrollWidth, minNameWidth));
			}
		};
		// Collapse before the first paint
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		observer.observe(name);
		return () => observer.disconnect();
	}, [present, locked]);

	return (
		<div ref={ref} data-dashboard-presence="" aria-hidden="true">
			<PresenceAvatars sessions={[...users.values()]} identity="userId" room={room} />
		</div>
	);
}

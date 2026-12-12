import { Avatar } from '@astryxdesign/core/Avatar';
import { AvatarGroup, AvatarGroupOverflow } from '@astryxdesign/core/AvatarGroup';
import fnv1a from '@sindresorhus/fnv1a';
import { durationVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { AnimatePresence, LazyMotion, domAnimation, m, useIsPresent } from 'motion/react';
import type { ReactNode } from 'react';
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
	avatar: {
		transitionProperty: 'opacity, filter',
		transitionDuration: `calc(${durationVars['--duration-fast']} * var(--motion-scale))`,
	},
	inactive: {
		opacity: 0.4,
		filter: 'grayscale(1)',
	},
	count: {
		fontVariantNumeric: 'tabular-nums',
	},
});

const maxShown = 3;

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

/** Other users in a shared dashboard or pane. Sessions other than each user's active one are grayed out. */
function PresenceAvatars({
	sessions,
	identity,
	xstyle,
	className,
}: {
	sessions: readonly PresentSession[];
	identity: 'userId' | 'sessionId';
	xstyle?: stylex.StyleXStyles;
	/** Global hooks, ex. `capture-invisible` */
	className?: string;
}) {
	// One more avatar would take the count's place
	const shown = sessions.length > maxShown + 1 ? sessions.slice(0, maxShown) : sessions;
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
										<Avatar
											name={session.name}
											data-presence-avatar
											tooltip={session.active ? session.name : `${session.name} (inactive)`}
											xstyle={[
												styles.avatar,
												styles.color(userColor(session.userId)),
												!session.active && styles.inactive,
											]}
										/>
									</PresenceAvatar>
								))}
								{shown.length < sessions.length && (
									<PresenceAvatar key="overflow">
										<AvatarGroupOverflow count={sessions.length - shown.length}>
											<span {...stylex.props(styles.count)}>
												<TextMorph>{`+${sessions.length - shown.length}`}</TextMorph>
											</span>
										</AvatarGroupOverflow>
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

/** Other users in a shared dashboard, once each, active if any of their sessions in it is */
export function DashboardPresence({ dashboardId }: { dashboardId: string }) {
	const sessions = usePresence(dashboardId);
	const users = new Map<string, PresentSession>();
	for (const session of sessions) {
		const other = users.get(session.userId);
		if (!other || (session.active && !other.active)) {
			users.set(session.userId, session);
		}
	}
	return <PresenceAvatars sessions={[...users.values()]} identity="userId" />;
}

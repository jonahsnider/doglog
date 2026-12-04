// Presence is shared the same way through a robot and through Cloud, see the shared-dashboards spec. Each connection
// sends this window's `getLocalPresence()` with `watchLocalPresence()`, and adds other users' sessions to `sessionsStore`.
import { useSelector } from '@tanstack/react-store';
import { createAtom } from '@tanstack/store';
import * as z from 'zod';
import { getDashboard, subscribeDashboards } from '@/dashboards/dashboards';
import { getFocusedPane } from '@/dashboards/panes';
import { displayNameStore, userIdStore } from '@/sharing/identity';

/** What a session shows others, sent as JSON */
export const presenceSchema = z.object({
	name: z.string(),
	/** The pane they last interacted with */
	paneId: z.string().optional(),
	/** When they last focused or used the session, in milliseconds since the epoch */
	lastActiveAt: z.number(),
});

export type Presence = z.infer<typeof presenceSchema>;

/** A tab or window of another user, viewing a shared dashboard */
export type Session = Presence & {
	userId: string;
	sessionId: string;
	dashboardId: string;
};

type Connection = 'robot' | 'cloud';

/** Other users' sessions on each connection, by a key unique to that connection */
const sessionsStore = createAtom<Readonly<Record<Connection, ReadonlyMap<string, Session>>>>({
	robot: new Map(),
	cloud: new Map(),
});

export function getSessions(connection: Connection): ReadonlyMap<string, Session> {
	return sessionsStore.get()[connection];
}

export function setSessions(connection: Connection, sessions: ReadonlyMap<string, Session>): void {
	sessionsStore.set((current) => ({ ...current, [connection]: sessions }));
}

/** The dashboard this window shows, and when the user last focused or used it */
const localActivityStore = createAtom<{ dashboardId: string | undefined; lastActiveAt: number }>({
	dashboardId: undefined,
	lastActiveAt: Date.now(),
});

/** Call when this window shows a dashboard, or `undefined` when it stops */
export function setViewedDashboard(dashboardId: string | undefined): void {
	localActivityStore.set((activity) => ({ ...activity, dashboardId }));
}

/** Activity more often than this doesn't update `lastActiveAt`, others only see it twice a second anyway */
const activityInterval = 1000;

function markActive(): void {
	const now = Date.now();
	if (now - localActivityStore.get().lastActiveAt >= activityInterval) {
		localActivityStore.set((activity) => ({ ...activity, lastActiveAt: now }));
	}
}

/** Mark this window active whenever it's focused or used, so others see which of a user's windows they're using */
export function trackActivity(): void {
	for (const type of ['focus', 'pointerdown', 'pointermove', 'keydown', 'wheel'] as const) {
		window.addEventListener(type, markActive, { capture: true, passive: true });
	}
}

/** What this window shows others, or `undefined` while it doesn't show a shared dashboard */
export function getLocalPresence(): { dashboardId: string; presence: Presence } | undefined {
	const { dashboardId, lastActiveAt } = localActivityStore.get();
	const dashboard = dashboardId === undefined ? undefined : getDashboard(dashboardId);
	if (dashboard?.shared !== true) {
		return undefined;
	}
	return {
		dashboardId: dashboard.id,
		presence: {
			name: displayNameStore.get(),
			// The first pane until another is focused, like keyboard shortcuts
			paneId: getFocusedPane(dashboard).id,
			lastActiveAt,
		},
	};
}

/**
 * Call `send` when this window's presence may have changed, at most once per `interval`.
 * Returns a function that stops watching.
 */
export function watchLocalPresence(interval: number, send: () => void): () => void {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let sentAt = 0;
	const run = () => {
		timer = undefined;
		sentAt = Date.now();
		send();
	};
	const schedule = () => {
		timer ??= setTimeout(run, Math.max(0, sentAt + interval - Date.now()));
	};

	// Includes focusing another pane
	const unsubscribeDashboards = subscribeDashboards(schedule);
	const subscriptions = [
		localActivityStore.subscribe(schedule),
		displayNameStore.subscribe(schedule),
		userIdStore.subscribe(schedule),
	];
	return () => {
		clearTimeout(timer);
		unsubscribeDashboards();
		for (const subscription of subscriptions) {
			subscription.unsubscribe();
		}
	};
}

/** A session shown in a shared dashboard. Only each user's most recently active session is active. */
export type PresentSession = Session & { active: boolean };

function presentSessions(
	connections: Readonly<Record<Connection, ReadonlyMap<string, Session>>>,
	dashboardId: string,
): PresentSession[] {
	// A session sharing through both a robot and Cloud shows once, as of its latest activity
	const sessions = new Map<string, Session>();
	for (const session of [...connections.robot.values(), ...connections.cloud.values()]) {
		const other = sessions.get(session.sessionId);
		if (!other || session.lastActiveAt > other.lastActiveAt) {
			sessions.set(session.sessionId, session);
		}
	}

	// Users can have sessions in several dashboards, their active one might be elsewhere
	const latest = new Map<string, number>();
	for (const session of sessions.values()) {
		latest.set(session.userId, Math.max(latest.get(session.userId) ?? 0, session.lastActiveAt));
	}

	const present: PresentSession[] = [];
	for (const session of sessions.values()) {
		if (session.dashboardId === dashboardId) {
			present.push({ ...session, active: session.lastActiveAt === latest.get(session.userId) });
		}
	}
	return present.toSorted((a, b) => a.name.localeCompare(b.name) || a.sessionId.localeCompare(b.sessionId));
}

function sameSessions(a: readonly PresentSession[], b: readonly PresentSession[]): boolean {
	return (
		a.length === b.length &&
		a.every((session, index) => {
			const other = b[index];
			return (
				other !== undefined &&
				session.sessionId === other.sessionId &&
				session.name === other.name &&
				session.paneId === other.paneId &&
				session.active === other.active
			);
		})
	);
}

/** Other users' sessions in a shared dashboard */
export function usePresence(dashboardId: string): PresentSession[] {
	return useSelector(sessionsStore, (sessions) => presentSessions(sessions, dashboardId), { compare: sameSessions });
}

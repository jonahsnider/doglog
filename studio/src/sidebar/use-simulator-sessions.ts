import { type RefObject, useLayoutEffect, useRef } from 'react';
import { duration, reducesMotion } from '@/lib/motion';
import { skipToken, useQuery } from '@tanstack/react-query';
import type { LiveSource } from '@/data/source';
import { previousSimulators, watchedProject } from '@/data/simulator-history';
import { sourceState } from '@/data/source-store';
import { sessionHost, sessionName, simulatorSessions } from '@/simulator/session';

export function useSimulatorSessions(live: LiveSource | undefined, collapsed: boolean) {
	const { data = [], refetch } = useQuery({
		queryKey: ['simulator-sessions'],
		queryFn: STUDIO_DESKTOP ? simulatorSessions : skipToken,
		networkMode: 'always',
		refetchInterval: 3000,
	});
	const running = data.map((session) => ({
		host: sessionHost(session),
		name: session.name,
		project: session.project,
	}));
	const previous = previousSimulators().filter(({ host }) => !running.some((run) => run.host === host));
	const watching = live && sessionName(live.host) !== undefined ? live : undefined;
	const available = running.length + previous.length > 0;
	const switchable =
		!collapsed && watching !== undefined && (previous.length > 0 || running.some((run) => run.host !== watching.host));
	if (watching?.status === 'disconnected' && !running.some((run) => run.host === watching.host)) {
		previous.unshift({
			host: watching.host,
			project: watchedProject(watching.host),
			start: sourceState.liveData?.start,
		});
	}
	return { running, previous, watching, available, switchable, refetch };
}

export function useSimulatorRow(
	listRef: RefObject<HTMLUListElement | null>,
	sessions: ReturnType<typeof useSimulatorSessions>,
	empty: boolean,
) {
	// Animate only the initial expansion. The switcher remounts the labels as other sessions come and go.
	const compact = sessions.available && !sessions.watching;
	const previous = useRef<{ focused: boolean; hovered: boolean } | null>(null);
	const capture = (item: HTMLLIElement | null) => {
		if (!item) {
			return undefined;
		}
		return () => {
			previous.current = { focused: item.contains(document.activeElement), hovered: item.matches(':hover') };
		};
	};
	useLayoutEffect(() => {
		const available = previous.current;
		previous.current = null;
		if (!available || !sessions.watching) {
			return;
		}
		const row = listRef.current?.firstElementChild;
		if (!(row instanceof HTMLElement)) {
			return;
		}
		if (available.focused) {
			row.querySelector<HTMLElement>('[role="checkbox"]')?.focus({ preventScroll: true });
		}
		// A pointer left over Watch shouldn't immediately reveal the new row's checkbox.
		if (available.hovered) {
			row.toggleAttribute('data-watch-hover', true);
		}
		if (reducesMotion()) {
			return;
		}
		const timing = { duration: duration.medium * 1000, easing: 'ease-in-out' };
		row
			.querySelector('[data-source-icon]')
			?.animate(
				[{ transform: 'translateY(calc((var(--size-element-md) - 48px) / 2))' }, { transform: 'none' }],
				timing,
			);
		row
			.querySelector('[data-source-labels] > :nth-child(2)')
			?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.45 }, { opacity: 1 }], timing);
	});

	const simulatorRow = sessions.watching
		? 'watching'
		: STUDIO_DESKTOP && (empty || sessions.available)
			? ''
			: undefined;
	return { simulatorRow, capture, compact };
}

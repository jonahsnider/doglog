import { spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useSyncExternalStore } from 'react';
import { Group, Panel } from 'react-resizable-panels';
import { getRobotHost } from '@/robot-target';
import { robotTargetStore } from '@/settings';
import { DashboardComputedEntries } from '@/computed/computed-section';
import { DashboardPanes } from '@/dashboards/dashboard-panes';
import { getDashboard, subscribeDashboards } from '@/dashboards/dashboards';
import { remoteId } from '@/relay/state';
import { connect, getSource, getSources } from '@/data/source';
import { EntryBrowser } from '@/entries/entry-browser';
import { useMobileLayout } from '@/lib/mobile-layout';
import { tuningDashboardId } from '@/tuning/tunables';
import { tuningWidgetType } from '@/widgets/registry';

const styles = stylex.create({
	fill: { height: '100%' },
	panes: {
		position: 'relative',
		isolation: 'isolate',
		height: '100%',
		paddingBlock: spacingVars['--spacing-1-5'],
		paddingInlineStart: spacingVars['--spacing-1-5'],
	},
	// Panes fill the screen below the top bar instead of floating on the frame
	mobilePanes: {
		paddingTop: 0,
		// Tuning has no timeline to keep its bottom controls clear of the home indicator.
		paddingBottom: `calc(${spacingVars['--spacing-1-5']} + env(safe-area-inset-bottom, 0px))`,
		paddingInlineStart: 0,
	},
});

export const Route = createFileRoute('/tuning')({
	// Loads the tuning widget alongside the page, so its pane doesn't start out with a spinner
	loader: () => tuningWidgetType.preload?.(),
	component: Tuning,
});

function Tuning() {
	// Unlisted dashboards are read when any dashboard changes, they're kept until their own document changes
	const dashboard = useSyncExternalStore(subscribeDashboards, () => getDashboard(tuningDashboardId)!);
	const mobile = useMobileLayout();

	// Tuning only works live, so opening the page connects unless the live session is already shown
	useEffect(() => {
		const shown = getSource();
		const attempt = new AbortController();
		const live = getSources().live;
		if (
			(live === undefined || remoteId(live.host) === undefined) &&
			(shown?.type !== 'live' || shown.status === 'disconnected')
		) {
			void connect(getRobotHost(robotTargetStore.get()), undefined, attempt.signal);
		}
		return () => attempt.abort();
	}, []);

	return (
		<>
			<Group orientation="horizontal" {...stylex.props(styles.fill)}>
				<Panel minSize="7rem" style={{ overflow: 'hidden' }}>
					<section aria-label="Tuning" {...stylex.props(styles.panes, mobile && styles.mobilePanes)}>
						<DashboardPanes dashboard={dashboard} />
					</section>
				</Panel>
				<EntryBrowser dashboard={dashboard} />
			</Group>
			<DashboardComputedEntries dashboardId={dashboard.id} />
		</>
	);
}

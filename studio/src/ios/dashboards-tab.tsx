import { Heading } from '@astryxdesign/core/Heading';
import { spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { SidebarContext, type SidebarContextProps } from '@/sidebar/sidebar-context';
import { SidebarDashboards } from '@/sidebar/sidebar-dashboards';
import { SourceList } from '@/sidebar/source-list';
import './ios.css';

const styles = stylex.create({
	list: {
		display: 'flex',
		flex: 1,
		flexDirection: 'column',
		minHeight: 0,
		overflowY: 'auto',
		paddingInline: spacingVars['--spacing-2'],
	},
	title: {
		paddingTop: spacingVars['--spacing-4'],
		paddingBottom: spacingVars['--spacing-2'],
		paddingInline: spacingVars['--spacing-2'],
	},
});

function noop(): void {}

const context: SidebarContextProps = {
	collapsed: false,
	open: true,
	isMobile: true,
	toggleSidebar: noop,
};

/**
 * The iOS app's Dashboards tab: the sidebar's sources, then its Shared and other dashboards, as a list that opens each
 * one full screen
 */
export function DashboardsTab() {
	return (
		<SidebarContext value={context}>
			<div data-sidebar="sidebar" data-ios-list="" {...stylex.props(styles.list)}>
				<Heading level={1} xstyle={styles.title}>
					Dashboards
				</Heading>
				<SourceList onShow={noop} />
				<SidebarDashboards />
			</div>
		</SidebarContext>
	);
}

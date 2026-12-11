import { Button } from '@astryxdesign/core/Button';
import { Navigate, createFileRoute, redirect, useRouter } from '@tanstack/react-router';
import LayoutDashboardIcon from 'lucide-react/icons/layout-dashboard';
import PlusIcon from 'lucide-react/icons/plus';
import { PageEmptyState } from '@/components/page-empty-state';
import { newDashboard } from '@/commands/commands';
import { getDashboards, useDashboards } from '@/dashboards/dashboards';
import { embedded } from '@/embed/mode';
import { useEditableDashboards } from '@/embed/options';
import { DashboardsTab } from '@/ios/dashboards-tab';
import { isMobileLayout, useMobileLayout } from '@/lib/mobile-layout';

export const Route = createFileRoute('/')({
	beforeLoad: () => {
		// The iOS app's phone layout lists them in its Dashboards tab instead
		if (STUDIO_IOS && isMobileLayout()) {
			return undefined;
		}
		const [dashboard] = getDashboards();
		return dashboard
			? redirect({
					to: '/dashboards/$dashboardId',
					params: { dashboardId: dashboard.id },
					replace: true,
				})
			: undefined;
	},
	component: Index,
});

/** Embeds get their dashboards from the page showing them, see the embedding spec */
function embedDescription(): string | undefined {
	if (!embedded) {
		return undefined;
	}
	return window.top === window
		? 'This page shows Studio inside another website, open it from a page that embeds it.'
		: "The page showing Studio hasn't given it any dashboards.";
}

function Index() {
	const [dashboard] = useDashboards();
	const router = useRouter();
	const editable = useEditableDashboards();
	const mobile = useMobileLayout();
	const dashboardsTab = STUDIO_IOS && mobile;

	if (dashboardsTab) {
		return <DashboardsTab />;
	}
	// Another window can add a dashboard while this one is on the empty page.
	if (dashboard) {
		return <Navigate to="/dashboards/$dashboardId" params={{ dashboardId: dashboard.id }} replace />;
	}

	return (
		<PageEmptyState
			icon={<LayoutDashboardIcon />}
			title="No dashboards"
			description={embedDescription()}
			actions={
				editable && (
					<Button label="New dashboard" variant="primary" icon={<PlusIcon />} onClick={() => newDashboard(router)} />
				)
			}
		/>
	);
}

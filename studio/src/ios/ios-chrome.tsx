// The iOS app's phone layout: a native tab bar between Dashboards, Logs, Tuning, and Settings, and dashboards full
// screen with their own top bar and their panes below the timeline. See the app-shell spec's iOS app
// requirements.
import { IconButton } from '@astryxdesign/core/IconButton';
import {
	colorVars,
	fontWeightVars,
	sizeVars,
	spacingVars,
	typeScaleVars,
	typographyVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useLocation, useParams, useRouter } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import ChevronLeftIcon from 'lucide-react/icons/chevron-left';
import PanelRightOpenIcon from 'lucide-react/icons/panel-right-open';
import { useEffect, useState } from 'react';
import { commandPaletteOpen } from '@/commands/command-palette-handle';
import { AppActionMenu, type MenuEntry } from '@/components/app-context-menu';
import { closeDashboards } from '@/dashboards/close-dashboards';
import { type Dashboard, lockDashboards, useDashboards } from '@/dashboards/dashboards';
import { useSources, visibleSources } from '@/data/source';
import { setEntryBrowserOpen } from '@/entries/editing';
import { type NativeTab, onNativeTabSelected, setNativeTabs } from '@/ios/native-ui';
import { paneTabsSlot } from '@/lib/mobile-layout';
import { useDashboardCopyItems } from '@/sidebar/dashboard-copy-items';
import { sourceLabels } from '@/sidebar/source-labels';
import { dashboardName } from '@doglog/dashboards/dashboards/label';
import './ios.css';

// Tab bars use a symbol's filled variant when it has one
const tabs: readonly (NativeTab & { path: '/' | '/logs' | '/tuning' | '/settings' })[] = [
	{ id: 'dashboards', title: 'Dashboards', systemImage: 'rectangle.grid.2x2.fill', path: '/' },
	{ id: 'logs', title: 'Logs', systemImage: 'folder.fill', path: '/logs' },
	{ id: 'tuning', title: 'Tuning', systemImage: 'slider.horizontal.3', path: '/tuning' },
	{ id: 'settings', title: 'Settings', systemImage: 'gearshape.fill', path: '/settings' },
];

/** The tab a page belongs to, Cloud is opened from Settings */
function tabFor(pathname: string): string {
	if (/^\/(?:logs|runs)(?:\/|$)/u.test(pathname)) {
		return 'logs';
	}
	if (pathname.startsWith('/tuning')) {
		return 'tuning';
	}
	if (/^\/(?:settings|cloud)(?:\/|$)/u.test(pathname)) {
		return 'settings';
	}
	return 'dashboards';
}

/** Whether a modal dialog or drawer is open, which the tab bar would cover since it's above the page */
function useModalOpen(): boolean {
	const [open, setOpen] = useState(false);
	useEffect(() => {
		const update = () => setOpen(document.querySelector('dialog[open]') !== null);
		const observer = new MutationObserver(update);
		observer.observe(document.body, {
			subtree: true,
			childList: true,
			attributes: true,
			attributeFilter: ['open'],
		});
		update();
		return () => observer.disconnect();
	}, []);
	return open;
}

/**
 * Shows the native tab bar while `shown`, and keeps pages clear of it with `--native-tab-bar-height`. It hides while a
 * dialog is open, including the command palette that a keyboard's shortcut opens.
 */
function NativeTabBar({ shown }: { shown: boolean }) {
	const router = useRouter();
	const selected = tabFor(useLocation({ select: (location) => location.pathname }));
	const palette = useSelector(commandPaletteOpen);
	const modal = useModalOpen();
	const visible = shown && !palette && !modal;
	useEffect(() => {
		const update = async () => {
			const height = await setNativeTabs([...tabs], selected, visible);
			// Kept while it hides, so a dialog over the page doesn't move it
			if (visible) {
				document.documentElement.style.setProperty('--native-tab-bar-height', `${height}px`);
			}
		};
		void update();
	}, [selected, visible]);
	useEffect(() => {
		document.documentElement.toggleAttribute('data-ios-tab-bar', shown);
	}, [shown]);
	useEffect(() => () => void setNativeTabs([...tabs], undefined, false), []);
	useEffect(() => {
		const listener = onNativeTabSelected((id) => {
			const tab = tabs.find((other) => other.id === id);
			if (tab !== undefined) {
				void router.navigate({ to: tab.path });
			}
		});
		return () => void listener.then((registered) => registered.unregister());
	}, [router]);
	return null;
}

const styles = stylex.create({
	bar: {
		display: 'grid',
		flexShrink: 0,
		gridTemplateColumns: `${sizeVars['--size-element-lg']} minmax(0, 1fr) ${sizeVars['--size-element-lg']}`,
		alignItems: 'center',
		gap: spacingVars['--spacing-2'],
		height: 56,
		paddingInline: `calc(${spacingVars['--spacing-3']} + env(safe-area-inset-left)) calc(${spacingVars['--spacing-3']} + env(safe-area-inset-right))`,
	},
	actions: {
		width: sizeVars['--size-element-lg'],
		height: sizeVars['--size-element-lg'],
	},
	title: {
		display: 'flex',
		flexDirection: 'column',
		alignItems: 'center',
		lineHeight: 1.2,
	},
	name: {
		maxWidth: '100%',
		overflow: 'hidden',
		fontFamily: typographyVars['--font-family-heading'],
		fontSize: typeScaleVars['--text-label-size'],
		fontWeight: fontWeightVars['--font-weight-semibold'],
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
	},
	source: {
		maxWidth: '100%',
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
		color: colorVars['--color-text-secondary'],
		fontSize: typeScaleVars['--text-supporting-size'],
	},
	pageTitle: {
		gridColumn: '2',
		justifySelf: 'center',
		fontFamily: typographyVars['--font-family-heading'],
		fontSize: typeScaleVars['--text-label-size'],
		fontWeight: fontWeightVars['--font-weight-semibold'],
	},
	end: { gridColumn: '3' },
	paneBar: {
		display: 'flex',
		flexShrink: 0,
		justifyContent: 'center',
		minHeight: 0,
		paddingBlock: spacingVars['--spacing-1'],
		paddingInline: 'env(safe-area-inset-left) env(safe-area-inset-right)',
	},
});

const setPaneTabsSlot = (element: HTMLElement | null) => {
	paneTabsSlot.set(element);
	return () => paneTabsSlot.set(null);
};

export const IosTabBar = STUDIO_IOS ? NativeTabBar : () => null;

/** Where the dashboard's pane bar goes, below the timeline, see `PhonePanes` */
export function IosPaneBar() {
	return <div ref={setPaneTabsSlot} data-ios-pane-bar="" {...stylex.props(styles.paneBar)} />;
}

/** Tuning's top bar, with the entry browser's button that dashboards have in their menu */
function IosTuningBar() {
	return (
		<header {...stylex.props(styles.bar)}>
			<span {...stylex.props(styles.pageTitle)}>Tuning</span>
			<IconButton
				label="Show entry browser"
				icon={<PanelRightOpenIcon />}
				variant="ghost"
				size="lg"
				xstyle={styles.end}
				onClick={() => setEntryBrowserOpen(true)}
			/>
		</header>
	);
}

function dashboardMenu(dashboard: Dashboard, copy: readonly MenuEntry[]): MenuEntry[] {
	const locked = dashboard.locked === true;
	return [
		{ label: 'Show entry browser', onSelect: () => setEntryBrowserOpen(true) },
		'separator',
		{
			label: locked ? 'Unlock dashboard' : 'Lock dashboard',
			onSelect: () => lockDashboards([dashboard.id], !locked),
		},
		...copy,
		'separator',
		{
			label: 'Close dashboard',
			destructive: true,
			onSelect: () => closeDashboards([dashboard.id]),
		},
	];
}

function IosDashboardBar({ dashboard }: { dashboard: Dashboard }) {
	const router = useRouter();
	const source = visibleSources(useSources())[0];
	const copy = useDashboardCopyItems(dashboard, router, true);
	const name = dashboardName(dashboard);
	return (
		<header {...stylex.props(styles.bar)}>
			<IconButton
				label="Dashboards"
				icon={<ChevronLeftIcon />}
				variant="ghost"
				size="lg"
				onClick={() => void router.navigate({ to: '/' })}
			/>
			<span {...stylex.props(styles.title)}>
				<span {...stylex.props(styles.name)}>{name}</span>
				<span {...stylex.props(styles.source)}>{sourceLabels(source).name}</span>
			</span>

			<AppActionMenu
				items={() => dashboardMenu(dashboard, copy)}
				label="Dashboard options"
				triggerXstyle={styles.actions}
			/>
		</header>
	);
}

/** The iOS app's top bar on a dashboard or Tuning, other pages have their own title */
export function IosTopBar({ route }: { route: string | undefined }) {
	const dashboardId = useParams({ strict: false, select: (params) => params.dashboardId });
	const dashboard = useDashboards().find(({ id }) => id === dashboardId);
	if (route === '/dashboards/$dashboardId') {
		return dashboard ? <IosDashboardBar dashboard={dashboard} /> : null;
	}
	return route === '/tuning' ? <IosTuningBar /> : null;
}

import { useEditableDashboards } from '@/embed/options';
import { ListPlusIcon } from '@/widgets/icons';
import { shortcuts } from '@/commands/shortcuts';
import { InlineShortcut } from '@/components/shortcut';
import { Button } from '@astryxdesign/core/Button';
import { DashboardIdContext } from '@/dashboards/panes';
import { sourceList, sourcesStore } from '@/data/source-store';
import { startEditing } from '@/entries/editing';
import { browseNativeEntries, nativeEntryBrowser } from '@/entries/native-browser';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Spinner } from '@astryxdesign/core/Spinner';
import { spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useSelector } from '@tanstack/react-store';
import { type ReactNode, use } from 'react';
import { WidgetBindingsContext } from '@/entries/drag';
import { usePaneSidebarSwipe } from '@/panes/use-pane-sidebar-swipe';

const styles = stylex.create({
	widget: {
		minHeight: '100%',
		justifyContent: 'center',
		paddingBlock: spacingVars['--spacing-6'],
	},
	loading: {
		display: 'grid',
		height: '100%',
		placeItems: 'center',
	},
});

/**
 * A widget waiting on something, filling it. `label` is shown under the spinner, or only announced when `hasVisibleLabel`
 * is false, for short waits like loading the widget's code.
 */
export function WidgetLoading({
	label,
	hasVisibleLabel = true,
	isCapturePending = false,
}: {
	label: string;
	hasVisibleLabel?: boolean;
	/** Whether copying an image waits for it, for content that's about to load rather than a connection */
	isCapturePending?: boolean;
}) {
	return (
		<div role="status" data-capture-pending={isCapturePending ? '' : undefined} {...stylex.props(styles.loading)}>
			<Spinner size="lg" aria-label={label} label={hasVisibleLabel ? label : undefined} />
		</div>
	);
}

export function WidgetEmpty({
	icon,
	title,
	description,
	children,
}: {
	icon: ReactNode;
	title: string;
	description?: string;
	children?: ReactNode;
}) {
	const swipe = usePaneSidebarSwipe(use(WidgetBindingsContext) !== undefined);
	return (
		<EmptyState
			{...swipe}
			icon={icon}
			title={title}
			description={description}
			actions={children}
			isCompact
			xstyle={styles.widget}
		/>
	);
}

export function NoEntries({ leds = false, children }: { leds?: boolean; children?: ReactNode }) {
	const widget = use(WidgetBindingsContext);
	const dashboardId = use(DashboardIdContext);
	const locked = widget?.locked === true;
	const readOnly = !useEditableDashboards();
	if (nativeEntryBrowser) {
		return (
			<NativeNoEntries paneId={locked ? undefined : widget?.paneId} leds={leds}>
				{children}
			</NativeNoEntries>
		);
	}
	return (
		<WidgetEmpty
			icon={<ListPlusIcon aria-hidden />}
			title="No entries"
			// oxlint-disable-next-line no-warning-comments -- Track the prerelease color formats
			// TODO: Mention color structs here once they ship.
			description={
				readOnly
					? undefined
					: locked
						? 'Unlock the dashboard to add entries.'
						: leds
							? 'Drag a string array here with one #RRGGBB color per LED.'
							: 'Drag entries here from the entry browser.'
			}
		>
			{widget && !locked && (
				<Button
					label="Add entries"
					data-edit-entries
					className="capture-invisible"
					endContent={<InlineShortcut hotkey={shortcuts.editEntries} />}
					onClick={() => startEditing(dashboardId, widget.paneId)}
				/>
			)}
			{children}
		</WidgetEmpty>
	);
}

/** The native apps can't drag entries onto widgets, and pick a log themselves. `paneId` is left out while the dashboard is locked. */
function NativeNoEntries({
	paneId,
	leds,
	children,
}: {
	paneId: string | undefined;
	leds: boolean;
	children: ReactNode;
}) {
	const hasSource = useSelector(sourcesStore, (sources) => sourceList(sources).length > 0);
	let description: string | undefined;
	if (paneId === undefined) {
		description = 'Unlock the dashboard to add entries.';
	} else if (!hasSource) {
		description = 'Open a log or connect to a robot.';
	} else if (leds) {
		description = 'Add a string array with one #RRGGBB color per LED.';
	}
	return (
		<WidgetEmpty icon={<ListPlusIcon aria-hidden />} title="No entries" description={description}>
			{paneId !== undefined && (
				<Button label={hasSource ? 'Add entries' : 'Open log'} onClick={() => browseNativeEntries(paneId)} />
			)}
			{children}
		</WidgetEmpty>
	);
}

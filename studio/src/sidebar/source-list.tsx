import { useSimulatorSessions, useSimulatorRow } from './use-simulator-sessions';
import { sessionEntries } from '@/simulator/start-simulator';
import { useRelayEntry } from '@/relay/destinations';
import { remoteId } from '@/relay/state';
import { RelayStatus } from '@/relay/controls';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import PlusIcon from 'lucide-react/icons/plus';
import { useSelector } from '@tanstack/react-store';
import { Fragment, useEffect, useRef, useState } from 'react';
import { MenuEntries, type MenuEntry } from '@/components/app-context-menu';
import { openLogUrlPrompt, shortcuts } from '@/commands/commands';
import { useVisibleEntries } from '@/data/data-store';
import { type ConnectTarget, findConnectTarget, showConnectInAddMenu } from '@/data/connect-target';
import { chooseLog } from '@/data/open-log';
import { supportsFileHandles } from '@/data/recent-logs';
import { closeLog, type LiveSource, sourceList, useSources, visibleSources } from '@/data/source';
import { useMoreRunLogs } from '@/storage/open-run';
import { getRobotHost } from '@/robot-target';
import { robotTargetStore } from '@/settings';
import { setSourceListElement } from '@/desktop/source-windows';
import { useMoveToEntry } from '@/sidebar/move-source';
import { useOpenRecentEntry } from '@/sidebar/open-recent-menu';
import { SectionLabel } from '@/sidebar/section-label';
import { useSidebar } from '@/sidebar/sidebar-context';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/sidebar/sidebar-ui';
import { SourceIcon } from '@/sidebar/source-icon';
import { SourceOffset } from '@/sidebar/source-offset';
import { MoreRunLogs } from '@/sidebar/more-run-logs';
import { useKeyboardDriving } from '@/simulator/keyboard-driving';
import { simulatorStore } from '@/simulator/connection';
import { SimulatorControlsCard } from '@/simulator/controls-card';
import { SimulatorSessions } from './simulator-sessions';
import { connectAction, connectLabels, liveItems, visibilityItems } from './source-actions';
import { SourceLabels, SourceRow } from '@/sidebar/source-row';
import { sectionLabelMarker } from './markers.stylex';

/** How many sources the rail shows before "+N" */
const railSources = 4;

const styles = stylex.create({
	// Without the header's gap, so the label sits on the list like the dashboards' does. Space below matches the gap
	// between the sidebar's other sections: a group's padding on either side, the gap between them, and a label's margin.
	section: {
		display: 'flex',
		flexDirection: 'column',
		paddingBottom: spacingVars['--spacing-3'],
		outline: 'none',
	},
	sectionAction: {
		marginInlineStart: 'auto',
		opacity: {
			default: 1,
			'@media (hover: hover)': {
				default: 0,
				':is([aria-expanded=true])': 1,
				[stylex.when.ancestor(':hover', sectionLabelMarker)]: 1,
				[stylex.when.ancestor(':focus-within', sectionLabelMarker)]: 1,
			},
		},
	},
	// Drawn as an icon, since the rail only shows icons
	more: {
		overflow: 'visible',
		fontSize: typeScaleVars['--text-supporting-size'],
		fontWeight: 500,
	},
});

/** Checks what Connect would connect to, which briefly connects to the NT server, so only when a menu opens */
function useConnectTarget() {
	const [target, setTarget] = useState<ConnectTarget>();
	const check = () => {
		void findConnectTarget(getRobotHost(robotTargetStore.get())).then(setTarget);
	};
	// On mount, so the label is ready when the menu first opens
	useEffect(check, []);
	return { target, check };
}

function useAddItems(
	live: LiveSource | undefined,
	target: ConnectTarget | undefined,
	remoteEntry: MenuEntry[],
): MenuEntry[] {
	const openRecent = useOpenRecentEntry();
	return [
		{ label: 'Open log', shortcut: shortcuts.openLog, onSelect: chooseLog },
		{ label: 'Open from URL…', shortcut: shortcuts.openLogUrl, onSelect: openLogUrlPrompt },
		...(STUDIO_DESKTOP || supportsFileHandles ? [openRecent] : []),
		...(showConnectInAddMenu(live)
			? ['separator' as const, connectAction(target === undefined ? 'Connect' : connectLabels[target])]
			: []),
		...sessionEntries,
		...remoteEntry,
	];
}

/** One row per source at the top of the sidebar, growing with each one, see the data-sources spec's source list */
export function SourceList({ onShow }: { onShow: () => void }) {
	const sources = useSources();
	// Re-render when logs' entries load, so their matches are read
	useVisibleEntries();
	const { collapsed, isMobile } = useSidebar();
	// Offered while the live session is connected to the simulator, never in the phone layout, see the simulator-controls spec
	const simulatorControls = useSelector(simulatorStore, ({ status }) => status !== 'off') && !isMobile;
	const robotEnabled = useSelector(simulatorStore, (view) => view.status === 'connected' && view.robot.enabled);
	useKeyboardDriving(simulatorControls && robotEnabled);
	const connect = useConnectTarget();
	const remoteEntry = useRelayEntry();

	const moveTo = useMoveToEntry();
	const listRef = useRef<HTMLUListElement>(null);
	useEffect(() => {
		setSourceListElement(listRef.current);
		return () => setSourceListElement(null);
	}, []);
	const { live, logs } = sources;
	const sessions = useSimulatorSessions(live, collapsed);

	const checkOnOpen = (open: boolean) => {
		if (open) {
			connect.check();
		}
	};
	const list = sourceList(sources);
	const empty = list.length === 0 && !sessions.available;
	const { simulatorRow, capture, compact } = useSimulatorRow(listRef, sessions, empty);
	const visible = visibleSources(sources);
	const addItems = useAddItems(live, connect.target, remoteEntry);
	const shown = collapsed ? list.slice(0, list.length > railSources ? railSources - 1 : railSources) : list;
	// Each run's logs that aren't open, below its last open log, apart from in the rail
	const moreLogsAfter = useMoreRunLogs(collapsed ? [] : shown);
	return (
		<div {...stylex.props(styles.section)}>
			<SectionLabel label="Sources">
				{/* With no source, the prompt row opens this menu instead */}
				{!empty && (
					<DropdownMenu
						alignment="end"
						onOpenChange={checkOnOpen}
						button={{
							label: 'Add a source',
							tooltip: 'Add a source',
							icon: <PlusIcon />,
							isIconOnly: true,
							variant: 'ghost',
							size: 'sm',
							xstyle: styles.sectionAction,
						}}
					>
						<MenuEntries items={addItems} />
					</DropdownMenu>
				)}
			</SectionLabel>
			<SidebarMenu ref={listRef} data-source-list={simulatorRow}>
				{compact && (
					<SidebarMenuItem ref={capture} data-available-simulators="">
						<SimulatorSessions sessions={sessions} />
					</SidebarMenuItem>
				)}
				{empty && (
					<SidebarMenuItem>
						<DropdownMenu
							aria-label="Add a source"
							menuWidth={224}
							onOpenChange={checkOnOpen}
							renderTrigger={(trigger) => (
								<SidebarMenuButton {...trigger} size="lg" tooltip="No data source">
									<SourceIcon source={undefined} />
									<SourceLabels name="No data source" detail="Open a log or connect" />
								</SidebarMenuButton>
							)}
						>
							<MenuEntries items={addItems} />
						</DropdownMenu>
					</SidebarMenuItem>
				)}
				{shown.map((source) => {
					const index = visible.indexOf(source);
					const move = moveTo(source);
					if (source.type === 'live') {
						return (
							<Fragment key="live">
								<SourceRow
									source={source}
									visibleIndex={index === -1 ? undefined : index}
									sampled={visible.length > 1}
									logIndex={undefined}
									menuItems={[
										...visibilityItems(source, list.length, visible.length),
										...liveItems(source, connect.target, logs.length > 0, remoteEntry),
										...(move === undefined ? [] : ['separator' as const, move]),
									]}
									onOpenChange={checkOnOpen}
									railDot={simulatorControls && robotEnabled}
									renderSwitcher={
										sessions.switchable
											? (sample) => <SimulatorSessions sessions={sessions} sample={sample} />
											: undefined
									}
								/>
								<RelayStatus remote={remoteId(source.host) !== undefined && source.status !== 'disconnected'} />
								{simulatorControls && !collapsed && (
									<li>
										<SimulatorControlsCard named={sessions.watching !== undefined} />
									</li>
								)}
							</Fragment>
						);
					}
					const items: MenuEntry[] = [
						...visibilityItems(source, list.length, visible.length),
						...(move === undefined ? [] : [move, 'separator' as const]),
						{ label: 'Close log', accessKey: 'Backspace', onSelect: () => closeLog(source.id) },
					];
					const more = moreLogsAfter.get(source.id);
					return (
						<Fragment key={source.id}>
							<SourceRow
								source={source}
								visibleIndex={index === -1 ? undefined : index}
								sampled={visible.length > 1}
								logIndex={logs.indexOf(source)}
								menuItems={items}
								header={
									source.status === 'loaded' && <SourceOffset id={source.id} manual={source.manualOffset === true} />
								}
							/>
							{more && more.logs.length > 0 && <MoreRunLogs run={more.run} logs={more.logs} />}
						</Fragment>
					);
				})}
				{shown.length < list.length && (
					<SidebarMenuItem>
						<SidebarMenuButton
							tooltip={`${list.length - shown.length} more sources`}
							aria-label={`Show ${list.length - shown.length} more sources`}
							onClick={onShow}
						>
							<svg aria-hidden viewBox="0 0 16 16" {...stylex.props(styles.more)}>
								<text x={8} y={12} textAnchor="middle" fill="currentColor">
									+{list.length - shown.length}
								</text>
							</svg>
						</SidebarMenuButton>
					</SidebarMenuItem>
				)}
			</SidebarMenu>
		</div>
	);
}

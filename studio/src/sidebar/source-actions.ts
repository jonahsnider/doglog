import menuCommands from '@/commands/menu-commands.json';
import { sessionEntries } from '@/simulator/start-simulator';
import { sessionName } from '@/simulator/session';
import { remoteId } from '@/relay/state';
import { canExportLive, exportLive, exportLiveShortcut } from '@/data/export-live';
import { lineUpWithLatestEnable } from '@/data/source-line-up';
import { watchSession } from '@/simulator/watch-session';
import { isSimulator, watchAddress } from '@/simulator/target';
import { shortcuts, startConnect } from '@/commands/commands';
import { isSourceTarget, type ConnectTarget } from '@/data/connect-target';
import { closeLive, disconnect, type LiveSource, solo, toggleHidden, type Source } from '@/data/source';
import type { MenuAction, MenuEntry } from '@/components/app-context-menu';

/** Hiding or showing a source, and the others while there are some */
export function visibilityItems(source: Source, sources: number, visible: number): MenuEntry[] {
	const hidden = source.hidden === true;
	const items: MenuEntry[] = [{ label: hidden ? 'Show' : 'Hide', onSelect: () => toggleHidden(source) }];
	if (sources > 1) {
		const alone = !hidden && visible === 1;
		items.push({ label: alone ? 'Show others' : 'Hide others', onSelect: () => solo(source) });
	}
	return [...items, 'separator'];
}

export const connectLabels: Record<ConnectTarget, string> = {
	robot: 'Connect to robot',
	simulator: 'Connect to simulator',
};

export const connectAction = (label: string): MenuAction => ({
	label,
	shortcut: shortcuts.connect,
	onSelect: startConnect,
});

/** The live session's menu: exporting once it has data, then connecting, disconnecting, or clearing the data */
export function liveItems(
	live: LiveSource,
	connectTarget: ConnectTarget | undefined,
	hasLogs: boolean,
	remoteEntry: MenuEntry[],
): MenuEntry[] {
	const items: MenuEntry[] = [];
	if (canExportLive()) {
		items.push(
			{
				label: menuCommands.exportLive.label + (STUDIO_DESKTOP ? '…' : ''),
				shortcut: exportLiveShortcut,
				onSelect: () => void exportLive(),
			},
			{
				label: menuCommands.exportLiveUncompressed.label + (STUDIO_DESKTOP ? '…' : ''),
				onSelect: () => void exportLive(false),
			},
			'separator',
		);
	}
	const remote = remoteId(live.host);
	if (live.status === 'disconnected' && (remote !== undefined || sessionName(live.host) !== undefined)) {
		items.push(...(remote === undefined ? sessionEntries : remoteEntry), { label: 'Clear', onSelect: closeLive });
	} else if (live.status === 'disconnected') {
		const target = isSimulator(live.host) ? 'simulator' : 'robot';
		// Connect switches to the other target when only it's reachable
		const label =
			connectTarget === undefined || isSourceTarget(live, connectTarget)
				? `Reconnect to ${target}`
				: connectLabels[connectTarget];
		const reconnect =
			watchAddress(live.host) === undefined
				? connectAction(label)
				: { label: 'Reconnect to simulator', onSelect: () => void watchSession(live.host) };
		items.push(reconnect, { label: 'Clear', onSelect: closeLive });
	} else {
		items.push({ label: 'Disconnect', onSelect: disconnect });
	}
	if (hasLogs) {
		items.push('separator', { label: 'Line up logs with latest enable', onSelect: () => lineUpWithLatestEnable() });
	}
	return items;
}

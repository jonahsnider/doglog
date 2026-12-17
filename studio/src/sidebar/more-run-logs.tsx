import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { colorVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import FilePlusIcon from 'lucide-react/icons/file-plus';
import { MenuEntries, type MenuEntry } from '@/components/app-context-menu';
import { SidebarMenuButton, SidebarMenuItem } from '@/sidebar/sidebar-ui';
import { SourceLabels } from '@/sidebar/source-row';
import { openRun } from '@/storage/open-run';
import { logLocation } from '@/storage/runs';
import { formatSize, runMatchLabel } from '@/sync/format';
import type { Run, RunLog } from '@/sync/runs';

const styles = stylex.create({
	// Logs that aren't open are dimmed, like hidden sources
	moreLogs: {
		color: colorVars['--color-text-secondary'],
	},
});

/**
 * A run's logs that aren't open, below its last open log, so its vendor logs are a click away, see the data-sources
 * spec's other logs from a run
 */
export function MoreRunLogs({ run, logs }: { run: Run; logs: readonly RunLog[] }) {
	const open = (toOpen: readonly RunLog[]) => void openRun(run, toOpen);
	const size = formatSize(logs.reduce((sum, log) => sum + log.size, 0));
	const items: MenuEntry[] = [
		...(logs.length > 1
			? [{ label: 'Open all', description: size, onSelect: () => open(logs) }, 'separator' as const]
			: []),
		...logs.map((log) => ({
			label: log.name,
			description: logLocation(log),
			onSelect: () => open([log]),
		})),
	];
	const name = logs.length === 1 ? '1 more log' : `${logs.length} more logs`;
	return (
		<SidebarMenuItem>
			<DropdownMenu
				alignment="end"
				menuWidth={280}
				renderTrigger={(trigger) => (
					<SidebarMenuButton {...trigger} size="lg" xstyle={styles.moreLogs}>
						<FilePlusIcon />
						<SourceLabels name={name} detail={`From ${runMatchLabel(run) ?? 'this run'}, ${size}`} />
					</SidebarMenuButton>
				)}
			>
				<MenuEntries items={items} />
			</DropdownMenu>
		</SidebarMenuItem>
	);
}

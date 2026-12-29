import { watchedProject } from '@/data/simulator-history';
import type { useSimulatorSessions } from './use-simulator-sessions';
import type { ReactNode } from 'react';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import { projectLabels, sessionName } from '@/simulator/session';
import {
	DropdownMenu,
	DropdownMenuGroup,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
} from '@astryxdesign/core/DropdownMenu';
import ChevronDownIcon from 'lucide-react/icons/chevron-down';
import MonitorPlayIcon from 'lucide-react/icons/monitor-play';
import { watchSession } from '@/simulator/watch-session';
import { useSidebar } from './sidebar-context';
import { SidebarMenuButton } from './sidebar-ui';
import { SourceLabels } from './source-row';
import { sourceLabels } from './source-labels';

type Sessions = ReturnType<typeof useSimulatorSessions>;

const started = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' });

function SessionGroups({ running, previous }: Pick<Sessions, 'running' | 'previous'>) {
	const showHeadings = running.length > 0 && previous.length > 0;
	const labels = projectLabels([...running, ...previous]);
	function option({ host, project, start }: { host: string; project: string | undefined; start?: number | undefined }) {
		const folder = project === undefined ? undefined : labels.get(project);
		const time = start === undefined ? undefined : started.format(start / 1000);
		const description = [folder, time].filter(Boolean).join(' · ');
		return (
			<Tooltip key={host} content={project} isEnabled={project !== undefined} placement="end">
				<DropdownMenuRadioItem value={host} label={sessionName(host)} description={description || undefined} />
			</Tooltip>
		);
	}
	return (
		<>
			{running.length > 0 && (
				<DropdownMenuGroup title={showHeadings ? 'Running sessions' : undefined}>
					{running.map((run) => option(run))}
				</DropdownMenuGroup>
			)}
			{previous.length > 0 && (
				<DropdownMenuGroup title={showHeadings ? 'Previous sessions' : undefined}>
					{previous.map((run) => option(run))}
				</DropdownMenuGroup>
			)}
		</>
	);
}

export function SimulatorSessions({ sessions, sample }: { sessions: Sessions; sample?: ReactNode }) {
	const { collapsed } = useSidebar();
	const { running, previous, watching, refetch } = sessions;
	const only = running.length === 1 && previous.length === 0 ? running[0] : undefined;
	if (!watching && only) {
		const action = `Watch ${only.name}`;
		return (
			<SidebarMenuButton
				aria-label={action}
				tooltip={
					collapsed ? (
						<>
							{action}
							<br />
							{only.project}
						</>
					) : (
						only.project
					)
				}
				isTooltipEnabled
				onClick={() => void watchSession(only.host)}
			>
				<MonitorPlayIcon />
				<SourceLabels name={only.name} />
			</SidebarMenuButton>
		);
	}
	const { name, detail } = watching
		? sourceLabels(watching)
		: {
				name:
					running.length === 0
						? 'Previous simulator sessions'
						: running.length === 1
							? '1 simulator running'
							: `${running.length} simulators running`,
				detail: undefined,
			};
	return (
		<DropdownMenu
			menuWidth={300}
			onOpenChange={(open) => {
				if (open) {
					void refetch();
				}
			}}
			renderTrigger={(trigger) => (
				<SidebarMenuButton
					{...trigger}
					size={watching ? 'lg' : 'md'}
					hasHoverFill={watching === undefined}
					tooltip={watching ? watchedProject(watching.host) : name}
					isTooltipEnabled={watching !== undefined}
					aria-label={watching ? `Switch simulator session, ${name}, ${detail}` : name}
				>
					{!watching && <MonitorPlayIcon />}
					<SourceLabels
						name={name}
						detail={detail}
						live={watching !== undefined}
						status={watching?.status}
						hidden={watching?.hidden === true}
					/>
					<ChevronDownIcon size={14} />
					{sample}
				</SidebarMenuButton>
			)}
		>
			<DropdownMenuRadioGroup
				label="Simulator sessions"
				value={watching?.host}
				hasCloseOnSelect
				onChange={(host) =>
					void watchSession(
						host,
						previous.some((run) => run.host === host),
					)
				}
			>
				<SessionGroups running={running} previous={previous} />
			</DropdownMenuRadioGroup>
		</DropdownMenu>
	);
}

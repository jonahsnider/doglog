import { runMatchLabel } from '@/sync/format';
import { Link } from '@astryxdesign/core/Link';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Spinner } from '@astryxdesign/core/Spinner';
import { colorVars, spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useRouter } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import ClockIcon from 'lucide-react/icons/clock';
import FileIcon from 'lucide-react/icons/file';
import { type ReactNode, useState } from 'react';
import { openLogs } from '@/commands/commands';
import { toastManager } from '@/components/toast';
import { openLogPath, openRecentLogHandle } from '@/data/open-log';
import { recentLogLabels, useRecentLogHandles, useRecentLogs } from '@/data/recent-logs';
import { SidebarMenuButton } from '@/sidebar/sidebar-ui';
import { loadingCloudRuns, useCloudRuns } from '@/storage/cloud-runs';
import { canReach, useListing } from '@/storage/listing';
import { openRun } from '@/storage/open-run';
import { cloudRuns, mergeRuns, recentRunLogs } from '@/storage/runs';
import { useTeamStorage } from '@/storage/team-storage';
import { matchIcons } from '@/sync/match-icons';
import type { Run } from '@/sync/runs';
import { useSyncedRuns } from '@/sync/synced-runs';

const limit = 5;
const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
const styles = stylex.create({
	section: { marginTop: spacingVars['--spacing-2'], marginInline: `calc(-1 * ${spacingVars['--spacing-1']})` },
	heading: {
		display: 'flex',
		alignItems: 'center',
		justifyContent: 'space-between',
		flexWrap: 'wrap',
		paddingInline: spacingVars['--spacing-2'],
		minHeight: '1.75rem',
		fontSize: typeScaleVars['--text-supporting-size'],
	},
	title: { fontSize: typeScaleVars['--text-label-size'], fontWeight: 500, color: colorVars['--color-text-secondary'] },
	placeholder: { display: 'flex', flexDirection: 'column', gap: spacingVars['--spacing-1'], flex: 1 },
	row: { width: '100%', color: colorVars['--color-text-primary'], paddingInline: spacingVars['--spacing-2'] },
	unavailable: { color: colorVars['--color-text-secondary'] },
	labels: { display: 'flex', flexDirection: 'column', minWidth: 0, alignItems: 'stretch', textAlign: 'start' },
	detail: { color: colorVars['--color-text-secondary'], fontSize: typeScaleVars['--text-supporting-size'] },
});

function Section({
	title,
	loading,
	more = false,
	children,
}: {
	title: 'Recently opened' | 'Recent runs';
	loading: boolean;
	more?: boolean;
	children: ReactNode;
}) {
	const router = useRouter();
	const runs = title === 'Recent runs';
	return (
		<section aria-label={title} aria-busy={loading} {...stylex.props(styles.section)}>
			<div {...stylex.props(styles.heading)}>
				<h3 {...stylex.props(styles.title)}>{title}</h3>
				{more && (
					<Link type="inherit" onClick={() => openLogs(router)}>
						See all
					</Link>
				)}
			</div>
			{loading
				? ['65%', '85%', '60%', '75%', '55%'].map((width, index) => (
						<SidebarMenuButton key={width} aria-hidden disabled size={runs ? 'lg' : 'sm'} xstyle={styles.row}>
							<Skeleton width="1rem" height="1rem" radius={1} index={index} />
							<span {...stylex.props(styles.placeholder)}>
								<Skeleton width={runs ? '35%' : width} height="0.8em" radius={1} index={index} />
								{runs && <Skeleton width="45%" height="0.65em" radius={1} index={index} />}
							</span>
						</SidebarMenuButton>
					))
				: children}
		</section>
	);
}

function RecentRow({
	label,
	detail,
	icon,
	unavailable,
	open,
}: {
	label: string;
	detail?: string;
	icon: ReactNode;
	unavailable?: string;
	open: (all: boolean) => Promise<unknown>;
}) {
	const [pending, setPending] = useState(false);
	const activate = (all: boolean) => {
		if (unavailable !== undefined) {
			toastManager.add({ type: 'error', title: unavailable });
			return;
		}
		setPending(true);
		void open(all).finally(() => setPending(false));
	};
	return (
		<SidebarMenuButton
			size={detail === undefined ? 'sm' : 'lg'}
			disabled={pending}
			aria-busy={pending}
			aria-disabled={pending || unavailable !== undefined}
			tooltip={unavailable ?? (detail === undefined ? label : undefined)}
			isTooltipEnabled
			xstyle={[styles.row, unavailable !== undefined && styles.unavailable]}
			onClick={(event) => activate(event.altKey)}
		>
			{pending ? <Spinner size="sm" aria-hidden /> : icon}
			<span {...stylex.props(styles.labels)}>
				<span className="overflow-fade">{label}</span>
				{detail !== undefined && (
					<span {...stylex.props(styles.detail)}>
						<span className="overflow-fade">{detail}</span>
					</span>
				)}
			</span>
		</SidebarMenuButton>
	);
}

function RecentlyOpened() {
	const saved = useRecentLogs();
	const paths = STUDIO_DESKTOP ? saved : [];
	const handles = useRecentLogHandles();
	if (paths.length === 0 && handles?.length === 0) {
		return null;
	}
	return (
		<Section title="Recently opened" loading={!handles}>
			{recentLogLabels(paths)
				.slice(0, limit)
				.map((label, index) => (
					<RecentRow key={paths[index]} label={label} icon={<FileIcon />} open={() => openLogPath(paths[index]!)} />
				))}
			{handles?.slice(0, limit).map(({ handle, id }) => (
				<RecentRow key={id} label={handle.name} icon={<FileIcon />} open={() => openRecentLogHandle(handle)} />
			))}
		</Section>
	);
}

function RunRow({ run, offline }: { run: Run; offline?: string }) {
	const Icon = run.kind === 'other' ? ClockIcon : matchIcons[run.kind].icon;
	const started = run.start ? time.format(run.start) : undefined;
	const day = run.start ? date.format(run.start) : undefined;
	const reachable = offline === undefined;
	const logs = recentRunLogs(run, { reachable });
	const available = logs.some((log) => log.path !== undefined || (log.stored !== undefined && log.missing !== true));
	return (
		<RecentRow
			label={runMatchLabel(run) ?? started ?? run.logs[0]!.name}
			detail={day !== undefined && run.match !== undefined ? `${day}, ${started}` : day}
			icon={<Icon />}
			unavailable={available ? undefined : (offline ?? 'This run’s logs are missing from storage.')}
			open={(all) => openRun(run, all ? recentRunLogs(run, { reachable, all }) : logs)}
		/>
	);
}

function RecentRuns() {
	const { localRuns, loading, demo } = useSyncedRuns();
	const storage = useTeamStorage();
	const cloud = useCloudRuns();
	const fetching = useSelector(loadingCloudRuns);
	const reachable = storage === null || canReach(storage.connection);
	// Follow background listing failures without starting another storage request.
	const listing = useListing({ enabled: false });
	const offline = reachable
		? listing.isError || listing.data?.error !== undefined
			? 'Your team’s storage is offline.'
			: undefined
		: 'This browser can’t reach your team’s storage. Open the run in the desktop app.';
	const local = demo ? [] : localRuns;
	const runs = (cloud ? mergeRuns(local, cloudRuns(cloud, undefined)) : local)
		.filter((run) => run.logs.length > 0)
		.toSorted((a, b) => b.start - a.start);
	const pending = loading || (storage !== null && !cloud && fetching);
	if (!pending && runs.length === 0) {
		return null;
	}
	return (
		<Section title="Recent runs" loading={pending && runs.length === 0} more={runs.length > limit}>
			{runs.slice(0, limit).map((run) => (
				<RunRow key={run.id ?? run.folder} run={run} offline={offline} />
			))}
		</Section>
	);
}

export function RecentSources() {
	return (
		<>
			<RecentlyOpened />
			<RecentRuns />
		</>
	);
}

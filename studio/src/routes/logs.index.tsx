import { RobotLogs } from '@/systemcore/logs';
import { Button } from '@astryxdesign/core/Button';
import { VStack } from '@astryxdesign/core/Layout';
import { spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import { join } from '@tauri-apps/api/path';
import { mkdir } from '@tauri-apps/plugin-fs';
import { openUrl, revealItemInDir } from '@tauri-apps/plugin-opener';
import FolderOpenIcon from 'lucide-react/icons/folder-open';
import FolderSyncIcon from 'lucide-react/icons/folder-sync';
import MonitorDownIcon from 'lucide-react/icons/monitor-down';
import PlayIcon from 'lucide-react/icons/play';
import { type ReactNode, useState } from 'react';
import { DownloadSettingsDrawer } from '@/sync/download-settings-drawer';
import { useSyncedRuns } from '@/sync/synced-runs';
import { SyncRow } from '@/sync/sync-row';
import { RobotRow } from '@/sync/sync-status';
import { NeedsSecret } from '@/cloud/add-device';
import { teamCodecStore } from '@/cloud/team-secret';
import { PageEmptyState } from '@/components/page-empty-state';
import { UtilityPage } from '@/components/utility-page';
import { DownloadButton } from '@/desktop/download-button';
import { isMobileDevice } from '@/lib/mobile-layout';
import { openLogPaths } from '@/data/open-log';
import type { AddFiles } from '@/storage/add-files-dialog';
import { useCanReachStorage } from '@/storage/listing';
import { openRun } from '@/storage/open-run';
import { RunsSection, type RunsView, UploadButton } from '@/storage/runs-section';
import { useTeamStorage } from '@/storage/team-storage';
import { UploadRow } from '@/storage/upload-row';
import { type Run, type RunLog, runSquares } from '@/sync/runs';
import { updateSyncSettings } from '@/sync/sync-settings';

export const Route = createFileRoute('/logs/')({
	// A folder to show in Files, from a link to a folder or a file that isn't a log
	validateSearch: (search: Record<string, unknown>): { folder?: string } => ({
		folder: typeof search['folder'] === 'string' ? search['folder'] : undefined,
	}),
	component: STUDIO_SYSTEMCORE ? RobotLogs : Logs,
});

const styles = stylex.create({
	// Side by side when there's room, see the log-sync spec's Logs page header
	rows: {
		display: 'grid',
		gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 22rem), 1fr))',
		gap: spacingVars['--spacing-3'],
	},
});

/** The robot's row and the upload row */
function SyncRows({ children }: { children: ReactNode }) {
	return <div {...stylex.props(styles.rows)}>{children}</div>;
}

function Logs() {
	const storage = useTeamStorage();
	const needsSecret = useSelector(teamCodecStore) === 'needs-secret';
	if (STUDIO_NATIVE) {
		return <SyncOverview needsSecret={needsSecret} />;
	}
	// The team's runs and storage need the team secret, see the team-secret spec
	if (needsSecret) {
		return (
			<UtilityPage title="Logs">
				<NeedsSecret />
			</UtilityPage>
		);
	}
	// Storage the web app can't reach still shows the team's runs, see the log-storage spec
	if (storage) {
		return <WebLogs />;
	}
	return (
		<PageEmptyState
			icon={<FolderSyncIcon />}
			title="Robot downloads need the desktop app"
			description="Browsers can’t download logs from your robot, use the DogLog Studio desktop app instead."
			actions={<DownloadButton />}
		/>
	);
}

/** The team's runs in the web app, which can't copy from the robot */
function WebLogs() {
	const navigate = useNavigate();
	const { folder: linkedFolder } = Route.useSearch();
	const [view, setView] = useState<RunsView>(linkedFolder === undefined ? 'runs' : 'files');
	const [adding, setAdding] = useState<AddFiles>();
	const reachable = useCanReachStorage();
	// Phones and tablets can't run the desktop app
	const offersDownload = !isMobileDevice();
	return (
		<UtilityPage title="Logs" actions={reachable && view === 'runs' && <UploadButton onAdd={setAdding} />}>
			<VStack gap={8}>
				<SyncRows>
					{offersDownload && (
						<SyncRow
							icon={MonitorDownIcon}
							title={
								reachable
									? 'Robot downloads need the desktop app'
									: 'Robot downloads and the team’s storage need the desktop app'
							}
						>
							<DownloadButton size="sm" />
						</SyncRow>
					)}
					{/* The row above already says when the storage needs the desktop app */}
					{(reachable || !offersDownload) && <UploadRow />}
				</SyncRows>
				<RunsSection
					localRuns={[]}
					view={view}
					onView={setView}
					folder={linkedFolder}
					adding={adding}
					onAdd={setAdding}
					onOpen={async (run, logs) => {
						void openRun(run, logs);
						await navigate({ to: '/' });
					}}
				/>
			</VStack>
		</UtilityPage>
	);
}

function SyncOverview({ needsSecret }: { needsSecret: boolean }) {
	const { status, folder, boardLogs, localRuns, enabled, demo } = useSyncedRuns();

	const storage = useTeamStorage();
	const reachable = useCanReachStorage();
	const navigate = useNavigate();
	const { folder: linkedFolder } = Route.useSearch();
	const [view, setView] = useState<RunsView>(linkedFolder === undefined ? 'runs' : 'files');
	const [adding, setAdding] = useState<AddFiles>();

	const { squares, members } = runSquares(boardLogs);
	const open = async (run: Run, logs?: readonly RunLog[]) => {
		if (demo && run.logs.every((log) => log.stored === undefined)) {
			return;
		}
		void openRun(run, logs);
		await navigate({ to: '/' });
	};
	const openSquare = async (name: string) => {
		// Demo logs aren't real files
		if (!folder || demo) {
			return;
		}
		// Opened like its run in the runs table, apart from logs still being copied, which aren't in a run yet
		const run = localRuns.find((candidate) => candidate.logs.some((log) => log.name === name));
		if (run) {
			await open(run);
			return;
		}
		const names = new Set(members.get(name) ?? [name]);
		const logs = folder.logs.filter((log) => names.has(log.name));
		// Shown in the sources at once, while they're read
		void openLogPaths(await Promise.all(logs.map((log) => join(folder.path, log.dir, log.name))));
		void navigate({ to: '/' });
	};

	const openFolder = async () => {
		if (!folder) {
			return;
		}
		const newest = localRuns[0]?.logs[0]?.path;
		if (STUDIO_IOS) {
			// iOS can't select a file in Files, so it opens the folder there
			await mkdir(folder.path, { recursive: true });
			await openUrl(`shareddocuments://${folder.path}`);
		} else if (newest === undefined) {
			await mkdir(folder.path, { recursive: true });
			await revealItemInDir(folder.path);
		} else {
			await revealItemInDir(newest);
		}
	};

	if (!enabled && (folder?.logs.length ?? 0) === 0 && !storage) {
		return (
			<PageEmptyState
				icon={<FolderSyncIcon />}
				title="Download logs from your robot"
				description="Studio downloads new logs while it’s open, and waits while the robot is enabled so it never slows it down."
				actions={
					<>
						<Button
							label="Start downloading"
							variant="primary"
							icon={<PlayIcon />}
							onClick={() => updateSyncSettings({ enabled: true, started: true })}
						/>
						<DownloadSettingsDrawer />
					</>
				}
			/>
		);
	}

	return (
		<UtilityPage
			title="Logs"
			actions={
				<>
					{reachable && view === 'runs' && <UploadButton onAdd={setAdding} />}
					<Button
						label={STUDIO_IOS ? 'Show in Files' : 'Open folder'}
						variant="ghost"
						size="sm"
						icon={<FolderOpenIcon />}
						onClick={() => void openFolder()}
					/>
					<DownloadSettingsDrawer />
				</>
			}
		>
			<VStack gap={8}>
				{needsSecret && <NeedsSecret />}
				<SyncRows>
					<RobotRow status={status} enabled={enabled} squares={squares} onOpen={(name) => void openSquare(name)} />
					<UploadRow />
				</SyncRows>
				<RunsSection
					localRuns={localRuns}
					view={view}
					onView={setView}
					folder={linkedFolder}
					adding={adding}
					onAdd={setAdding}
					onOpen={open}
				/>
			</VStack>
		</UtilityPage>
	);
}

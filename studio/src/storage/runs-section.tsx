import { AnimatePresence } from 'motion/react';
// The team's runs from the sync folder and Cloud on the Logs page, see the log-storage spec's runs table and files
import { Button } from '@astryxdesign/core/Button';
import { Center } from '@astryxdesign/core/Center';
import { VStack } from '@astryxdesign/core/Layout';
import { useSelector } from '@tanstack/react-store';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import { useHotkey } from '@tanstack/react-hotkeys';
import { Text } from '@astryxdesign/core/Text';
import { colorVars, radiusVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import UploadIcon from 'lucide-react/icons/upload';
import { type DragEvent, useState } from 'react';
import { shortcuts } from '@/commands/commands';
import { toastManager } from '@/components/toast';
import { TooltipLabel } from '@/components/tooltip-label';
import { getSources } from '@/data/source-store';
import { useFileDropTarget } from '@/desktop/file-drop';
import { type AddFiles, AddFilesDialog } from '@/storage/add-files-dialog';
import { chooseFiles, filesFromPaths } from '@/storage/choose-files';
import { fileRun } from '@/storage/file-run';
import { FilesView } from '@/storage/files-view';
import { isAddable } from '@/storage/format';
import { ConfirmCloudDialog } from '@/cloud/confirm-cloud-action';
import { type Change, queueChanges, useCloudRuns } from '@/storage/cloud-runs';
import { fetchRunsAt, loadOlderRuns, olderRunsStore, searchRuns } from '@/storage/cloud-runs-fetch';
import { canReach, useCanReachStorage, useListing, listingFailed } from '@/storage/listing';
import { cloudRuns, mergeRuns, missingFiles } from '@/storage/runs';
import { RunsTable } from '@/storage/runs-table';
import { useTeamStorage } from '@/storage/team-storage';
import { uploadLogs, useUploadStatus } from '@/storage/uploads';
import type { Run, RunLog } from '@/sync/runs';

const styles = stylex.create({
	dropZone: { borderRadius: radiusVars['--radius-container'], outlineOffset: 8 },
	dragging: { outline: `2px dashed ${colorVars['--color-accent']}` },
});

const listedFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** Remove runs' missing files from Cloud, and runs whose files are all missing, see the log-storage spec's remove missing files */
function removeMissing(runs: readonly Run[]): void {
	queueChanges(
		runs.flatMap((run): Change[] => {
			const missing = missingFiles(run);
			if (run.id !== undefined && missing.length === run.logs.length + run.videos.length) {
				return [{ type: 'removeRun', run: run.id }];
			}
			return missing.flatMap((file) =>
				file.fileId === undefined ? [] : [{ type: 'remove', file: { id: file.fileId } }],
			);
		}),
	);
}

/** Finds runs in Cloud that match a search, since older runs aren't on every device. Does nothing without Cloud. */
const search = (text: string) => void searchRuns(text).catch(() => {});

/** Loads the team's runs from before last season, which aren't on every device, see the log-storage spec's recent runs */
function OlderRuns() {
	const { done, loading } = useSelector(olderRunsStore);
	const cloud = useCloudRuns();
	if (done || !cloud) {
		return null;
	}
	return (
		<Center>
			<Button
				label="Load older runs"
				variant="ghost"
				size="sm"
				isLoading={loading}
				onClick={() =>
					void loadOlderRuns().catch(() => toastManager.add({ type: 'error', title: 'Couldn’t load older runs' }))
				}
			/>
		</Center>
	);
}

function useRunDrop(canDrop: boolean, onAdd: (add: AddFiles) => void) {
	const [webDragging, setWebDragging] = useState(false);
	const { ref: dropRef, over: dropOver } = useFileDropTarget(
		(name) => canDrop && isAddable(name),
		(paths) => {
			if (!STUDIO_NATIVE) {
				return;
			}
			const add = async () => {
				const videos = uploadLogs(await filesFromPaths(paths));
				if (videos.length > 0) {
					onAdd({ type: 'files', files: videos });
				}
			};
			void add();
		},
	);
	const dropProps = canDrop && {
		onDragOver: (event: DragEvent<HTMLDivElement>) => {
			if (event.dataTransfer.types.includes('Files')) {
				event.preventDefault();
				event.dataTransfer.dropEffect = 'copy';
				setWebDragging(true);
			}
		},
		onDragLeave: (event: DragEvent<HTMLDivElement>) => {
			if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) {
				setWebDragging(false);
			}
		},
		onDrop: (event: DragEvent<HTMLDivElement>) => {
			setWebDragging(false);
			const files = [...event.dataTransfer.files].filter((file) => isAddable(file.name));
			if (files.length > 0) {
				// Taken here instead of opening the logs in the window
				event.preventDefault();
				const videos = uploadLogs(
					files.map((file) => ({ name: file.name, size: file.size, modified: file.lastModified, file })),
				);
				if (videos.length > 0) {
					onAdd({ type: 'files', files: videos });
				}
			}
		},
	};

	return { dropRef, dropProps, dragging: webDragging || dropOver };
}

function useCanUpload() {
	const team = useTeamStorage();
	return team !== null && canReach(team.connection) && team.connection.restriction !== 'read-only';
}

/** Chooses logs and videos to upload to the team's runs, for the Logs page header */
export function UploadButton({ onAdd }: { onAdd: (add: AddFiles) => void }) {
	if (!useCanUpload()) {
		return null;
	}
	const chooseAndAdd = async () => {
		const videos = uploadLogs(await chooseFiles());
		if (videos.length > 0) {
			onAdd({ type: 'files', files: videos });
		}
	};
	return <Button label="Upload" variant="ghost" size="sm" icon={<UploadIcon />} onClick={() => void chooseAndAdd()} />;
}

function ListingError({ listing }: { listing: ReturnType<typeof useListing> }) {
	return listing.data?.error === undefined ? (
		listing.error && (
			<Text type="supporting" color="secondary">
				Couldn’t refresh team storage.
			</Text>
		)
	) : (
		<Text type="supporting" color="secondary">
			Couldn’t refresh team storage. Missing-file notices are based on the last check on{' '}
			{listedFormat.format(listing.data.at)}.
		</Text>
	);
}

export type RunsView = 'runs' | 'files';

/**
 * The runs table, or the Files view while the team has storage. Logs and videos dropped on it upload to runs, through
 * `adding`, which the page's Upload button also sets.
 */
export function RunsSection({
	localRuns,
	view,
	onView,
	folder,
	adding,
	onAdd,
	onOpen,
}: {
	localRuns: readonly Run[];
	view: RunsView;
	onView: (view: RunsView) => void;
	/** The folder Files starts in */
	folder?: string | undefined;
	adding: AddFiles | undefined;
	onAdd: (add: AddFiles | undefined) => void;
	/** Open a run's logs, its robot logs unless `logs` names others */
	onOpen: (run: Run, logs?: readonly RunLog[]) => Promise<void>;
}) {
	const reachable = useCanReachStorage();
	const canDrop = useCanUpload() && view === 'runs' && !adding;
	useHotkey(shortcuts.showRuns, () => onView('runs'), { enabled: reachable });
	useHotkey(shortcuts.showFiles, () => onView('files'), { enabled: reachable });
	const listing = useListing();
	const cloud = useCloudRuns();
	const upload = useUploadStatus();
	const { dropRef, dropProps, dragging } = useRunDrop(canDrop, onAdd);
	// The run being opened, since logs from storage download before the workspace shows them
	const [opening, setOpening] = useState<Run>();
	const [removing, setRemoving] = useState<Run[]>([]);
	const removingFiles = removing.reduce((sum, run) => sum + missingFiles(run).length, 0);
	const storedRuns = cloud ? cloudRuns(cloud, listing.data) : [];
	const runs = cloud ? mergeRuns(localRuns, storedRuns, reachable && !listingFailed(listing)) : localRuns;
	const open = (run: Run, logs?: readonly RunLog[]) => {
		// A video that isn't linked to a log yet is linked when it's opened
		const [video] = run.videos;
		if (!reachable) {
			toastManager.add({ type: 'error', title: 'Your team’s storage needs the desktop app' });
		} else if (run.logs.length === 0 && video?.file !== undefined) {
			onAdd({ type: 'link', video });
		} else if (!opening) {
			setOpening(run);
			void onOpen(run, logs).finally(() => setOpening(undefined));
		}
	};
	const viewControl = (
		<SegmentedControl label="View" value={view} onChange={(value) => onView(value === 'files' ? 'files' : 'runs')}>
			<Tooltip content={<TooltipLabel label="Runs" shortcut={shortcuts.showRuns} />}>
				<SegmentedControlItem value="runs" label="Runs" />
			</Tooltip>
			<Tooltip content={<TooltipLabel label="Files" shortcut={shortcuts.showFiles} />}>
				<SegmentedControlItem value="files" label="Files" />
			</Tooltip>
		</SegmentedControl>
	);

	return (
		<VStack gap={4}>
			<AnimatePresence>
				{adding && <AddFilesDialog add={adding} runs={runs} onClose={() => onAdd(undefined)} />}
			</AnimatePresence>
			<ConfirmCloudDialog
				open={removing.length > 0}
				onOpenChange={(isOpen) => {
					if (!isOpen) {
						setRemoving([]);
					}
				}}
				label="Remove"
				title={`Remove ${count(removingFiles, 'missing file')} from Cloud?`}
				description={`${count(removing.length, 'run')} will lose ${removingFiles === 1 ? 'its' : 'their'} sync and other details in Cloud. Putting a file back at its path in storage, or at another path with the same name and size, fixes it instead.`}
				failureMessage="Couldn’t remove the missing files"
				destructive
				onConfirm={() => {
					removeMissing(removing);
					return Promise.resolve();
				}}
			/>
			<ListingError listing={listing} />
			{view === 'files' && reachable ? (
				<VStack gap={4}>
					{viewControl}
					<FilesView
						files={listing.data?.files ?? []}
						initialFolder={folder}
						onOpen={(file, files) => {
							const { run, log } = fileRun(file, { files, runs: storedRuns, localRuns, sources: getSources().logs });
							if (!run.id) {
								// Don't delay opening an older log while Cloud finds the other files in its run.
								void fetchRunsAt(file.path).catch(() => {});
							}
							open(run, [log]);
						}}
					/>
				</VStack>
			) : (
				<div ref={dropRef} {...dropProps} {...stylex.props(styles.dropZone, dragging && styles.dragging)}>
					<RunsTable
						runs={runs}
						hasStorage={cloud !== undefined}
						upload={upload}
						opening={opening}
						tools={reachable && viewControl}
						onOpen={open}
						onRemoveMissing={cloud && setRemoving}
						onSearch={search}
					/>
					<OlderRuns />
				</div>
			)}
		</VStack>
	);
}

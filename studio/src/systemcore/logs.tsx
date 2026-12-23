import { AnimatePresence } from 'motion/react';
import { RunsTable } from '@/storage/runs-table';
import { defaultRunLogs, type Run, type RunLog } from '@/sync/runs';
import { robotRuns } from './robot-runs';
import { Button } from '@astryxdesign/core/Button';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ConfirmCloudDialog } from '@/cloud/confirm-cloud-action';

import { toastManager } from '@/components/toast';
import { UtilityPage } from '@/components/utility-page';
import { openLog } from '@/data/source';
import { formatSize } from '@/sync/format';
import { parseLogName } from '@/sync/log-names';
import { failedFiles, listing, type RobotFile } from './api';

function url(file: RobotFile) {
	const { volume, name, revision } = file;
	const params = new URLSearchParams({ volume, name, revision });
	return `/api/log?${params}`;
}

async function openFile(file: RobotFile) {
	try {
		const response = await fetch(url(file));
		if (!response.ok) {
			throw new Error();
		}
		await openLog(new File([await response.blob()], file.name));
	} catch {
		toastManager.add({
			type: 'error',
			title: `Couldn’t open ${file.name}`,
			description: 'Refresh the list and try again.',
		});
	}
}

async function openFiles(files: RobotFile[]) {
	for (const item of files) {
		// react-doctor-disable-next-line react-doctor/async-await-in-loop -- Limit each run to one transfer at a time on the robot
		await openFile(item); // oxlint-disable-line no-await-in-loop
	}
}

function download(file: RobotFile) {
	const link = document.createElement('a');
	link.href = url(file);
	link.download = file.name;
	link.click();
}

export function RobotLogs() {
	const { data, isError, refetch, isFetching } = useQuery({
		queryKey: ['systemcore-logs'],
		networkMode: 'always',
		refetchInterval: 60_000,
		retry: false,
		queryFn: async ({ signal }) => {
			const response = await fetch('/api/logs', { signal });
			if (!response.ok) {
				throw new Error('Could not list logs');
			}
			return listing.parse(await response.json());
		},
	});
	const [remove, setRemove] = useState<RobotFile[]>([]);
	const [rename, setRename] = useState<RobotFile>();

	const { data: status } = useQuery({
		queryKey: ['systemcore-paused'],
		networkMode: 'always',
		refetchInterval: 5000,
		retry: false,
		queryFn: async ({ signal }) => {
			const response = await fetch('/api/paused', { signal });
			if (!response.ok) {
				throw new Error('Could not check robot status');
			}
			return listing.shape.paused.parse(await response.json());
		},
	});
	const paused = status ?? data?.paused ?? false;
	const [opening, setOpening] = useState<Run>();
	const { runs, file, name } = robotRuns(data?.files ?? []);
	function open(run: Run, logs: readonly RunLog[] = defaultRunLogs(run)) {
		if (paused || opening) {
			return;
		}
		setOpening(run);
		void openFiles(logs.map((log) => file(log))).finally(() => setOpening(undefined));
	}
	function actions(log: RunLog) {
		const item = file(log);
		return [
			{ label: 'Open', disabled: paused, onSelect: () => void openFile(item) },
			{ label: 'Download', disabled: paused, onSelect: () => download(item) },
			{ label: 'Rename…', disabled: paused || item.recent, onSelect: () => setRename(item) },
			{ label: 'Delete…', disabled: paused || item.recent, destructive: true, onSelect: () => setRemove([item]) },
		];
	}
	const size = remove.reduce((sum, item) => sum + item.size, 0);
	async function change(filesToChange: RobotFile[], newName?: string) {
		const response = await fetch('/api/logs', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ files: filesToChange, next: newName ?? null }),
		});
		if (!response.ok) {
			throw new Error('Log operation failed');
		}
		const failures = failedFiles.parse(await response.json());
		if (failures.length > 0) {
			toastManager.add({
				type: 'error',
				title: `Couldn’t update ${failures.join(', ')}`,
				description: 'Check for a duplicate name, an active log, or a robot that is still enabled.',
			});
		}

		await refetch();
	}
	return (
		<UtilityPage
			title="Logs"
			actions={<Button label="Refresh" size="sm" isLoading={isFetching && !data} onClick={() => void refetch()} />}
		>
			<VStack gap={4}>
				<HStack gap={3} wrap="wrap">
					{data?.volumes.map((v) => (
						<Text key={v.name} type="supporting" color="secondary">
							<Text type="inherit" weight="medium">
								{v.name}
							</Text>{' '}
							has {formatSize(v.free)} free
						</Text>
					))}
				</HStack>
				{paused && <Text>Log transfers and changes resume 10 seconds after the robot is disabled.</Text>}
				{isError && <Text>Couldn’t read logs from Systemcore. Refresh to try again.</Text>}
				{data && (
					<RunsTable
						runs={runs}
						hasStorage={false}
						upload={{ type: 'no-storage' }}
						opening={opening}
						onOpen={open}
						robot={{
							paused,
							name,
							storage: (run) => [...new Set(run.logs.map((log) => file(log).volume))].join(', '),
							menu: (run) =>
								run.logs.length === 1
									? actions(run.logs[0]!)
									: run.logs.map((log) => ({ label: `${log.name} on ${file(log).volume}`, items: actions(log) })),
							bulk: (selected, clear) => {
								const files = selected.flatMap((run) => run.logs.map((log) => file(log)));
								if (paused || files.length === 0 || files.some((item) => item.recent)) {
									return [];
								}
								return [
									{
										label: 'Delete logs…',
										variant: 'destructive',
										onClick: () => {
											setRemove(files);
											clear();
										},
									},
								];
							},
						}}
					/>
				)}
			</VStack>
			<ConfirmCloudDialog
				open={remove.length > 0}
				onOpenChange={() => setRemove([])}
				title={remove.length === 1 ? `Delete ${remove[0]?.name}?` : `Delete ${remove.length} logs?`}
				description={`This permanently deletes ${remove.length} ${remove.length === 1 ? 'file' : 'files'} (${formatSize(size)}) from the robot. This can’t be undone.`}
				label="Delete"
				destructive
				failureMessage="Couldn’t delete logs"
				onConfirm={() => change(remove)}
			/>
			<AnimatePresence>
				{rename && <Rename file={rename} close={() => setRename(undefined)} change={change} />}
			</AnimatePresence>
		</UtilityPage>
	);
}

function Rename({
	file: rename,
	close,
	change,
}: {
	file: RobotFile;
	close: () => void;
	change: (files: RobotFile[], name: string) => Promise<void>;
}) {
	const [base, setBase] = useState(() => rename.name.slice(0, rename.name.lastIndexOf('.')));
	const extension = rename.name.slice(rename.name.lastIndexOf('.'));
	const next = base.trim() + extension;
	return (
		<ConfirmCloudDialog
			open
			onOpenChange={close}
			title="Rename log"
			description={`The file will keep its ${extension} extension.`}
			label="Rename"
			failureMessage="Choose a valid file name"
			onConfirm={async () => {
				if (!base.trim() || /[\\/]/u.test(base) || base.startsWith('.')) {
					throw new Error();
				}
				if (next !== rename.name) {
					await change([rename], next);
				}
			}}
		>
			<TextInput
				label="File name"
				value={base}
				onChange={setBase}
				hasAutoFocus
				width="100%"
				description={
					parseLogName(next) === undefined
						? 'Desktop Studio won’t automatically download logs with this name.'
						: undefined
				}
			/>
		</ConfirmCloudDialog>
	);
}

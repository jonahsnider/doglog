import { Icon } from '@astryxdesign/core/Icon';
import FileVideoIcon from 'lucide-react/icons/file-video';
import * as stylex from '@stylexjs/stylex';
import { RunPicker } from '@/storage/run-picker';
import { VideoBatch } from '@/storage/video-batch';
import {
	runOption,
	runAt,
	unsorted,
	useVideoChoices,
	videoOffset,
	videoPath,
	type VideoChoice,
	type RunOption,
} from '@/storage/video-choices';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@/components/dialog';
import { HStack, Layout, LayoutContent, LayoutFooter, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useState, type ReactNode } from 'react';
import { toastManager } from '@/components/toast';
import type { ChosenFile } from '@/storage/choose-files';
import { createStorage } from '@/storage/client';
import { queueChanges } from '@/storage/cloud-runs';
import type { StorageConnection } from '@/storage/connection';
import { cameraFromName, recordingStart } from '@/storage/format';
import { refreshListing } from '@/storage/listing';
import { type RunRef, runKey, videoRunKey } from '@/storage/reconcile';
import { useTeamStorage } from '@/storage/team-storage';
import { addUploads } from '@/storage/uploads';
import { moveVideo } from '@/storage/video-files';
import type { Run, RunVideo } from '@/sync/runs';

/** What to add: videos a member chose or dropped, or a video in storage that isn't linked to a run yet */
export type AddFiles = { type: 'files'; files: ChosenFile[] } | { type: 'link'; video: RunVideo };

const styles = stylex.create({
	filename: { overflowWrap: 'anywhere' },
});

/** A run in Cloud, or the one its logs will make once they're uploaded */
const runRef = (run: Run): RunRef => (run.id === undefined ? { key: runKey(run.folder, run.group) } : { id: run.id });

async function linkVideo(connection: StorageConnection, video: RunVideo, run: Run, camera: string): Promise<boolean> {
	try {
		const from = video.file!;
		const to = await moveVideo(createStorage(connection), { file: from, poster: video.poster }, run.folder);
		queueChanges([
			to === from
				? { type: 'assign', file: { path: to }, run: runRef(run) }
				: { type: 'move', from, to, run: runRef(run) },
			{ type: 'update', file: { path: to }, camera },
		]);
		return true;
	} catch (error) {
		toastManager.add({ type: 'error', title: 'Couldn’t link the video', description: String(error) });
		return false;
	} finally {
		refreshListing();
	}
}

function VideoDialog({
	title,
	label,
	batch = false,
	onClose,
	confirm,
	disabled,
	saving = false,
	note,
	children,
}: {
	title: string;
	label: string;
	batch?: boolean;
	onClose: () => void;
	confirm: () => void;
	disabled: string | undefined;
	saving?: boolean;
	note?: string | undefined;
	children: ReactNode;
}) {
	return (
		<Dialog
			isOpen
			onOpenChange={(open) => !open && onClose()}
			purpose="form"
			width={batch ? 960 : 520}
			maxHeight="calc(100dvh - 48px)"
		>
			<Layout
				header={<DialogHeader title={title} onOpenChange={(open) => !open && onClose()} />}
				content={
					<LayoutContent>
						<VStack gap={3}>{children}</VStack>
					</LayoutContent>
				}
				footer={
					<LayoutFooter>
						<HStack gap={2} hAlign="end" vAlign="center" wrap="wrap">
							{note !== undefined && (
								<Text type="supporting" color="secondary">
									{note}
								</Text>
							)}
							<HStack gap={2}>
								<Button label="Cancel" variant="ghost" onClick={onClose} />
								<Button
									label={label}
									variant="primary"
									isLoading={saving}
									isDisabled={disabled !== undefined}
									tooltip={disabled}
									onClick={confirm}
								/>
							</HStack>
						</HStack>
					</LayoutFooter>
				}
			/>
		</Dialog>
	);
}

function SingleVideo({
	name,
	choice,
	options,
	upload = false,
	change,
}: {
	name: string;
	choice: VideoChoice;
	options: RunOption[];
	upload?: boolean;
	change: (patch: Partial<VideoChoice>) => void;
}) {
	return (
		<>
			<HStack gap={2} vAlign="center">
				<Icon icon={FileVideoIcon} color="secondary" size="sm" />
				<Text type="label" xstyle={styles.filename}>
					{name}
				</Text>
			</HStack>
			<TextInput
				label="Camera name"
				placeholder="Stands"
				value={choice.camera}
				width="100%"
				onChange={(camera) => change({ camera })}
			/>
			{upload && choice.run === '' ? (
				<Text color="secondary">Checking video…</Text>
			) : (
				<RunPicker allowUnsorted={upload} options={options} value={choice.run} onChange={(run) => change({ run })} />
			)}
		</>
	);
}

function LinkVideoDialog({ video, options, onClose }: { video: RunVideo; options: RunOption[]; onClose: () => void }) {
	const team = useTeamStorage();
	const name = video.file?.split('/').at(-1) ?? video.camera;
	const [choice, setChoice] = useState<VideoChoice>(() => {
		const start = recordingStart(name);
		return {
			run: start === undefined ? '' : (runAt(options, start)?.value ?? ''),
			camera: cameraFromName(name, video.camera),
		};
	});
	const [saving, setSaving] = useState(false);
	const run = options.find((option) => option.value === choice.run)?.run;
	const blocked =
		team?.connection.restriction !== undefined &&
		run !== undefined &&
		run.folder !== video.file?.split('/').slice(0, -1).join('/');
	const reason = blocked ? 'This storage connection can’t move videos between folders.' : undefined;
	const confirm = async () => {
		if (!team || !run || video.file === undefined || blocked) {
			return;
		}
		setSaving(true);
		const linked = await linkVideo(team.connection, video, run, choice.camera.trim() || video.camera);
		// react-doctor-disable-next-line react-doctor/no-loading-flag-reset-outside-finally -- linkVideo catches storage errors.
		setSaving(false);
		if (linked) {
			onClose();
		}
	};
	return (
		<VideoDialog
			title="Link video to a run"
			label="Link video"
			confirm={() => void confirm()}
			onClose={onClose}
			saving={saving}
			disabled={run ? reason : 'Choose a run to link this video.'}
		>
			<SingleVideo
				name={name}
				options={options}
				choice={choice}
				change={(patch) => setChoice({ ...choice, ...patch })}
			/>
			{reason && <Text>{reason}</Text>}
		</VideoDialog>
	);
}

function UploadVideosDialog({
	videos,
	runs,
	options,
	onClose,
}: {
	videos: ChosenFile[];
	runs: Run[];
	options: RunOption[];
	onClose: () => void;
}) {
	const batch = videos.length > 1;
	const { choices, setChoices } = useVideoChoices(videos, runs);
	const byId = new Map(options.map((option) => [option.value, option]));
	const update = (indexes: number[], patch: Partial<VideoChoice>) =>
		setChoices((current) => {
			const next = current.slice();
			for (const i of indexes) {
				next[i] = { ...next[i]!, ...patch };
			}
			return next;
		});
	const paths = videos.map((file, i) => videoPath(file, choices[i]!, byId.get(choices[i]!.run)?.run));
	const duplicate = new Set(paths).size !== paths.length;
	const checking = choices.some((choice) => choice.run === '');
	const invalid = choices.some((choice) => choice.run !== unsorted && !byId.has(choice.run));

	const count = choices.filter((item) => item.run === unsorted).length;
	const problem = invalid
		? 'Choose another run for videos whose run is no longer available.'
		: duplicate
			? 'Videos with the same filename need different destination folders.'
			: undefined;
	function confirm() {
		addUploads(
			videos.map((file, i) => {
				const item = choices[i]!;
				const run = byId.get(item.run)?.run;
				const path = paths[i]!;
				return {
					...file,
					path,
					video: {
						camera: item.camera.trim() || cameraFromName(file.name),
						offset: videoOffset(run, item.start),
						run: run ? runRef(run) : { key: videoRunKey(path) },
					},
				};
			}),
		);
		onClose();
	}
	return (
		<VideoDialog
			title={batch ? 'Upload videos' : 'Upload video'}
			label={batch ? `Upload ${videos.length} videos` : 'Upload video'}
			onClose={onClose}
			batch={batch}
			confirm={confirm}
			disabled={checking ? 'Wait for Studio to check the videos.' : problem}
			note={batch && count > 0 ? `${count} will go to Unsorted` : undefined}
		>
			{batch ? (
				<VideoBatch files={videos} choices={choices} options={options} byId={byId} update={update} />
			) : (
				<SingleVideo
					name={videos[0]!.name}
					options={options}
					choice={choices[0]!}
					upload
					change={(patch) => update([0], patch)}
				/>
			)}
			{!checking && problem && <Text>{problem}</Text>}
		</VideoDialog>
	);
}

export function AddFilesDialog({ add, runs, onClose }: { add: AddFiles; runs: readonly Run[]; onClose: () => void }) {
	const withLogs = runs.filter((run) => run.logs.length > 0);
	const options = withLogs.map((run) => runOption(run));
	return add.type === 'link' ? (
		<LinkVideoDialog video={add.video} options={options} onClose={onClose} />
	) : (
		<UploadVideosDialog videos={add.files} runs={withLogs} options={options} onClose={onClose} />
	);
}

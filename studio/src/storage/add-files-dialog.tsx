// Adds logs and videos to the team's runs, see the log-storage spec's upload logs and videos
import { runMatchLabel } from '@/sync/format';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack, Layout, LayoutContent, LayoutFooter, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useEffect, useEffectEvent, useState } from 'react';
import { toastManager } from '@/components/toast';
import type { ChosenFile } from '@/storage/choose-files';
import { createStorage } from '@/storage/client';
import { queueChanges } from '@/storage/cloud-runs';
import { type StorageConnection, joinPath } from '@/storage/connection';
import { cameraFromName, unsortedFolder } from '@/storage/format';
import { refreshListing } from '@/storage/listing';
import { type RunRef, runKey, videoRunKey } from '@/storage/reconcile';
import { teamStorageStore } from '@/storage/team-storage';
import { addUploads } from '@/storage/uploads';
import { inspectVideo, moveVideo } from '@/storage/video-files';
import type { Run, RunVideo } from '@/sync/runs';

/** What to add: videos a member chose or dropped, or a video in storage that isn't linked to a run yet */
export type AddFiles = { type: 'files'; files: ChosenFile[] } | { type: 'link'; video: RunVideo };

const unsorted = 'unsorted';
/** How long a run is taken to last when Cloud doesn't have its duration, about a match */
const defaultRunSeconds = 180;
const runFormat = new Intl.DateTimeFormat(undefined, {
	weekday: 'short',
	month: 'short',
	day: 'numeric',
	hour: 'numeric',
	minute: '2-digit',
});

/** The run whose log was enabled for the most of when the video was recorded, `undefined` when none was */
function suggestRun(runs: readonly Run[], start: number, end: number): Run | undefined {
	let best: { run: Run; overlap: number } | undefined;
	for (const run of runs) {
		const runEnd = run.start + (run.duration ?? defaultRunSeconds) * 1000;
		const overlap = Math.min(end, runEnd) - Math.max(start, run.start);
		if (overlap > 0 && (!best || overlap > best.overlap)) {
			best = { run, overlap };
		}
	}
	return best?.run;
}

interface VideoChoice {
	/** The run's `runValue()`, or `unsorted` */
	run: string;
	camera: string;
	/** When the video started recording, from when it stopped and its length */
	start: number;
}

/** Identifies a run in the run selector, runs only on this computer don't have an ID yet */
const runValue = (run: Run) => run.id ?? `local:${run.folder}`;
/** A run in Cloud, or the one its logs will make once they're uploaded */
const runRef = (run: Run): RunRef => (run.id === undefined ? { key: runKey(run.folder) } : { id: run.id });

/** The video's sync with a run, where a moment in the video is the moment in the log plus the offset */
const offsetFor = (run: Run | undefined, videoStart: number) => (run ? (run.start - videoStart) / 1000 : 0);

/** Move an unlinked video into a run, returns whether it worked */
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

export function AddFilesDialog({ add, runs, onClose }: { add: AddFiles; runs: readonly Run[]; onClose: () => void }) {
	const withLogs = runs.filter((run) => run.logs.length > 0);
	const videos = add.type === 'files' ? add.files : [];
	const [choices, setChoices] = useState<Record<string, VideoChoice>>({});
	const [linkChoice, setLinkChoice] = useState<VideoChoice>(() =>
		add.type === 'link'
			? {
					run: withLogs[0] ? runValue(withLogs[0]) : unsorted,
					// A video Cloud doesn't have a camera for is named by its file, so suggest one from that instead
					camera:
						add.video.file?.endsWith(add.video.camera) === true ? cameraFromName(add.video.camera) : add.video.camera,
					start: 0,
				}
			: { run: unsorted, camera: '', start: 0 },
	);
	const [saving, setSaving] = useState(false);

	// Snapshot the runs for each selection so storage refreshes don't overwrite the user's choices.
	const runsForSuggestion = useEffectEvent(() => withLogs);
	useEffect(() => {
		if (add.type !== 'files') {
			return undefined;
		}
		const candidateRuns = runsForSuggestion();
		let active = true;
		const suggest = async () => {
			const found = await Promise.all(
				add.files.map(async (file) => {
					const { duration } = await inspectVideo('file' in file ? { file: file.file } : { localPath: file.localPath });
					const start = file.modified - (duration ?? 0) * 1000;
					const run = duration === undefined ? undefined : suggestRun(candidateRuns, start, file.modified);
					return [
						file.name,
						{ run: run ? runValue(run) : unsorted, camera: cameraFromName(file.name), start },
					] as const;
				}),
			);
			if (active) {
				setChoices(Object.fromEntries(found));
			}
		};
		void suggest();
		return () => {
			active = false;
		};
	}, [add]);

	const options = [
		...withLogs.map((run) => ({
			value: runValue(run),
			label:
				run.start === 0
					? (runMatchLabel(run) ?? run.folder)
					: `${runMatchLabel(run) ?? 'Run'} on ${runFormat.format(run.start)}`,
		})),
		...(add.type === 'files' ? [{ value: unsorted, label: 'Unsorted, link it later' }] : []),
	];
	const runAt = (value: string) => withLogs.find((run) => runValue(run) === value);
	const ready = videos.every((file) => choices[file.name] !== undefined);

	const confirm = async () => {
		if (add.type === 'files') {
			addUploads(
				videos.map((file) => {
					const choice = choices[file.name]!;
					const run = runAt(choice.run);
					const path = joinPath(run?.folder ?? unsortedFolder(new Date(choice.start)), file.name);
					return {
						...file,
						path,
						video: {
							camera: choice.camera.trim() || cameraFromName(file.name),
							offset: offsetFor(run, choice.start),
							run: run ? runRef(run) : { key: videoRunKey(path) },
						},
					};
				}),
			);
			onClose();
			return;
		}
		const team = teamStorageStore.get();
		const run = runAt(linkChoice.run);
		if (!team || !run || add.video.file === undefined) {
			return;
		}
		setSaving(true);
		const linked = await linkVideo(team.connection, add.video, run, linkChoice.camera.trim() || add.video.camera);
		// react-doctor-disable-next-line react-doctor/no-loading-flag-reset-outside-finally -- `linkVideo()` doesn't throw
		setSaving(false);
		if (linked) {
			onClose();
		}
	};

	const videoRow = (name: string, choice: VideoChoice | undefined, onChange: (choice: VideoChoice) => void) => (
		<VStack key={name} gap={2}>
			<Text type="label" maxLines={1}>
				{name}
			</Text>
			{choice ? (
				<HStack gap={2} wrap="wrap">
					<StackItem size="fill">
						<Selector
							label="Run"
							options={options}
							value={choice.run}
							width="100%"
							onChange={(run) => onChange({ ...choice, run })}
						/>
					</StackItem>
					<TextInput
						label="Camera"
						placeholder="Stands"
						value={choice.camera}
						width={160}
						onChange={(camera) => onChange({ ...choice, camera })}
					/>
				</HStack>
			) : (
				<Text type="supporting" color="secondary">
					Finding the run it’s from…
				</Text>
			)}
		</VStack>
	);

	return (
		<Dialog isOpen onOpenChange={(open) => !open && onClose()} width={520}>
			<Layout
				height="auto"
				header={
					<DialogHeader
						title={add.type === 'link' ? 'Link video to a run' : 'Upload videos'}
						onOpenChange={(open) => !open && onClose()}
					/>
				}
				content={
					<LayoutContent>
						<VStack gap={5}>
							{add.type === 'link' &&
								videoRow(add.video.file?.split('/').at(-1) ?? add.video.camera, linkChoice, setLinkChoice)}
							{videos.map((file) =>
								videoRow(file.name, choices[file.name], (choice) =>
									setChoices((current) => ({ ...current, [file.name]: choice })),
								),
							)}
						</VStack>
					</LayoutContent>
				}
				footer={
					<LayoutFooter>
						<HStack gap={2} hAlign="end">
							<Button label="Cancel" variant="ghost" onClick={onClose} />
							<Button
								label={add.type === 'link' ? 'Link' : 'Upload'}
								variant="primary"
								isLoading={saving}
								isDisabled={!ready || options.length === 0}
								onClick={() => void confirm()}
							/>
						</HStack>
					</LayoutFooter>
				}
			/>
		</Dialog>
	);
}

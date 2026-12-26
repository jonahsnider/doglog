import { useEffect, useEffectEvent, useState } from 'react';
import type { ChosenFile } from '@/storage/choose-files';
import { cameraFromName, unsortedFolder } from '@/storage/format';
import { joinPath } from '@/storage/connection';
import { videoDuration } from '@/storage/video-files';
import { runMatchLabel } from '@/sync/format';
import type { Run } from '@/sync/runs';

export const unsorted = 'unsorted';
const runValue = (run: Run) => run.id ?? `local:${run.folder}`;
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' });

export function runOption(run: Run) {
	const day = run.start ? dateFormat.format(run.start) : 'No date';
	const time = run.start ? timeFormat.format(run.start) : run.logs[0]!.name;
	const match = runMatchLabel(run);
	const label = [match, day, time].filter(Boolean).join(', ');
	const counts = new Map<string, number>();
	for (const { camera: name, file } of run.videos) {
		const camera = file === undefined ? name : cameraFromName(file.split('/').at(-1)!, name);
		counts.set(camera, (counts.get(camera) ?? 0) + 1);
	}
	return {
		cameras: Array.from(counts, ([name, count]) => (count === 1 ? name : `${name} (${count})`)).join(', '),
		value: runValue(run),
		day,
		time,
		match,
		label,
		run,
		search: [label, run.folder, ...run.logs.map((log) => log.name)].join(' ').toLowerCase(),
	};
}
export type RunOption = ReturnType<typeof runOption>;

export interface VideoChoice {
	camera: string;
	run: string;
	start?: number;
}

// Runs with no known date use zero for their start time.
export function videoOffset(run: Run | undefined, start: number | undefined) {
	return run && run.start !== 0 && start !== undefined ? (run.start - start) / 1000 : 0;
}

export function videoPath(file: ChosenFile, choice: VideoChoice, run: Run | undefined) {
	return joinPath(run?.folder ?? unsortedFolder(new Date(choice.start ?? file.modified)), file.name);
}

const runEnd = (run: Run) => run.start + (run.duration ?? 180) * 1000;

/** Stored videos lack a duration. Prefer the most recently started run still in progress. */
export function runAt(options: readonly RunOption[], start: number) {
	let best: RunOption | undefined;
	for (const option of options) {
		const { run } = option;
		if (run.start > (best?.run.start ?? 0) && run.start <= start && start < runEnd(run)) {
			best = option;
		}
	}
	return best;
}

/** Use the largest overlap, assuming about a match for runs without a known duration. */
export function suggestRun(runs: readonly Run[], start: number, end: number) {
	let best: Run | undefined;
	let longest = 0;
	for (const run of runs) {
		const overlap = Math.min(end, runEnd(run)) - Math.max(start, run.start);
		if (overlap > longest) {
			best = run;
			longest = overlap;
		}
	}
	return best;
}

// Bound concurrent video elements even for a whole season of recordings.
function checkVideos(
	files: readonly ChosenFile[],
	runs: readonly Run[],
	onResult: (index: number, start: number | undefined, run: string) => void,
) {
	const queue = files.entries();
	let cancelled = false;
	async function inspect() {
		const entry = queue.next();
		if (entry.done === true) {
			return;
		}
		const [index, file] = entry.value;
		const duration = await videoDuration(file).catch(() => undefined);
		if (cancelled) {
			return;
		}
		const start = duration === undefined ? undefined : file.modified - duration * 1000;
		const run = start === undefined ? undefined : suggestRun(runs, start, file.modified);
		onResult(index, start, run ? runValue(run) : unsorted);
		void inspect();
	}
	for (let i = 0; i < 4; i++) {
		void inspect();
	}
	return () => {
		cancelled = true;
	};
}

/** Index by position since videos from different cameras can have identical filenames. */
export function useVideoChoices(files: readonly ChosenFile[], runs: readonly Run[]) {
	const [choices, setChoices] = useState<VideoChoice[]>(() =>
		files.map((file) => ({ camera: cameraFromName(file.name), run: '' })),
	);
	const snapshot = useEffectEvent(() => runs);
	useEffect(
		() =>
			checkVideos(files, snapshot(), (index, start, run) => {
				setChoices((current) => current.map((choice, i) => (i === index ? { ...choice, start, run } : choice)));
			}),
		[files],
	);
	return { choices, setChoices };
}

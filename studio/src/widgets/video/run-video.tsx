// A video widget playing a run's video from the team's runs, see `widget-video` in the specs' run videos and clips from
// one camera
import { Button } from '@astryxdesign/core/Button';
import { HStack, StackItem } from '@astryxdesign/core/Layout';
import { Selector } from '@astryxdesign/core/Selector';
import ClapperboardIcon from 'lucide-react/icons/clapperboard';
import { useState, useSyncExternalStore } from 'react';
import { useSource } from '@/data/source';
import { queueChanges, useCloudRuns } from '@/storage/cloud-runs';
import { youtubeId } from '@/storage/format';
import { canReach, useListing } from '@/storage/listing';
import { useStorageUrl } from '@/storage/media';
import { cloudRuns } from '@/storage/runs';
import { useTeamStorage } from '@/storage/team-storage';
import type { Run, RunVideo as RunVideoFile } from '@/sync/runs';
import { getCursorTime, subscribeTimeline } from '@/timeline/timeline';
import { WidgetEmpty, WidgetLoading } from '@/widgets/widget-empty';
import type { WidgetProps } from '@/widgets/widget-type';
import { timelineTimeAt } from '@/widgets/video/follow-cursor';
import { clipAt, runVideoValue, type Sync } from '@/widgets/video/source';
import { useSyncing } from '@/widgets/video/state';
import { SyncedVideo } from '@/widgets/video/synced-video';

/** The team's runs, `undefined` until Cloud sends them */
function useRuns(): Run[] | undefined {
	const cloud = useCloudRuns();
	const listing = useListing();
	return cloud && cloudRuns(cloud, listing.data);
}

/** The cameras of the team's videos, for picking a run's video. Empty without storage. */
function useCameras(): string[] {
	const runs = useRuns() ?? [];
	const cameras = runs.flatMap((run) => run.videos.map((video) => video.camera));
	return [...new Set(cameras)].toSorted((a, b) => a.localeCompare(b));
}

/** Play the time base's run's video by its camera, offered when the team has videos */
export function RunVideoPicker({ setOption }: Pick<WidgetProps, 'setOption'>) {
	const cameras = useCameras();
	const [camera, setCamera] = useState<string>();
	if (cameras.length === 0) {
		return null;
	}
	const chosen = camera ?? cameras[0]!;
	return (
		<HStack gap={2} vAlign="end" width="100%">
			<StackItem size="fill">
				<Selector label="Run video" size="sm" width="100%" options={cameras} value={chosen} onChange={setCamera} />
			</StackItem>
			<Button label="Play" size="sm" onClick={() => setOption('video', runVideoValue(chosen))} />
		</HStack>
	);
}

const clipId = (video: RunVideoFile) => video.fileId ?? video.file ?? video.youtube;

/**
 * The time base's run and its video from `camera`. When the camera has several clips, it's the one at the cursor, kept
 * while the pane is in Sync mode.
 */
function useRunClip(camera: string, paneId: string): { run: Run | undefined; video: RunVideoFile | undefined } {
	const runs = useRuns();
	const source = useSource();
	const fileName = source?.type === 'log' ? source.fileName : undefined;
	const run =
		fileName === undefined ? undefined : runs?.find((candidate) => candidate.logs.some((log) => log.name === fileName));
	const clips =
		run?.videos.filter(
			(candidate) => candidate.missing !== true && candidate.camera.toLowerCase() === camera.toLowerCase(),
		) ?? [];
	const syncing = useSyncing(paneId) !== undefined;
	const [syncingClip, setSyncingClip] = useState<string>();
	// Only the clip's ID, so this renders again when the cursor reaches another clip, not every time it moves
	const atCursor = useSyncExternalStore(subscribeTimeline, () => {
		const clip = clipAt(clips, timelineTimeAt(getCursorTime()));
		return clip && clipId(clip);
	});
	if (syncing && syncingClip === undefined && atCursor !== undefined) {
		setSyncingClip(atCursor);
	} else if (!syncing && syncingClip !== undefined) {
		setSyncingClip(undefined);
	}
	const shown = syncing ? (syncingClip ?? atCursor) : atCursor;
	return { run, video: clips.find((clip) => clipId(clip) === shown) };
}

/** The time base's run's video from `camera`, lined up with the video's sync from Cloud */
export function RunVideo({
	camera,
	paneId,
	setOption,
}: Pick<WidgetProps, 'paneId' | 'setOption'> & { camera: string }) {
	const team = useTeamStorage();
	const runs = useRuns();
	const { run, video } = useRunClip(camera, paneId);
	const reachable = team !== null && canReach(team.connection);
	const url = useStorageUrl(video?.file, 'video');

	if (!team) {
		return (
			<WidgetEmpty
				icon={<ClapperboardIcon />}
				title={`Can’t play the run’s ${camera} video`}
				description="Run videos are kept in a Cloud team’s storage."
			/>
		);
	}
	if (runs === undefined) {
		return <WidgetLoading label="Loading video" hasVisibleLabel={false} isCapturePending />;
	}
	if (!run || !video) {
		return (
			<WidgetEmpty
				icon={<ClapperboardIcon />}
				title={`No ${camera} video`}
				description={
					run
						? `The time base’s run doesn’t have a video from ${camera}.`
						: 'The time base isn’t a log from one of your team’s runs.'
				}
			/>
		);
	}

	// A moment in the video is the moment in the log plus the offset
	const sync: Sync = { log: Math.max(0, -video.offset), video: Math.max(0, video.offset) };
	const saveSync = (next: Sync) => {
		if (video.fileId !== undefined) {
			queueChanges([
				{ type: 'update', file: { id: video.fileId }, offset: Math.round((next.video - next.log) * 1000) / 1000 },
			]);
		}
	};
	const id = video.youtube === undefined ? undefined : youtubeId(video.youtube);
	if (id !== undefined) {
		return (
			<SyncedVideo
				key={id}
				paneId={paneId}
				sync={sync}
				setOption={setOption}
				video={{ kind: 'youtube', id }}
				saveSync={saveSync}
			/>
		);
	}
	if (!reachable) {
		return (
			<WidgetEmpty
				icon={<ClapperboardIcon />}
				title={`Can’t play the run’s ${camera} video`}
				description="Your team’s storage needs the desktop app."
			/>
		);
	}
	if (url === undefined) {
		return <WidgetLoading label="Loading video" hasVisibleLabel={false} isCapturePending />;
	}
	return (
		<SyncedVideo
			key={url}
			paneId={paneId}
			sync={sync}
			setOption={setOption}
			video={{ kind: 'file', url }}
			saveSync={saveSync}
		/>
	);
}

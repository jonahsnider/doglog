import { useCloudRuns } from '@/storage/cloud-runs';
import { useListing } from '@/storage/listing';
import { cloudRuns } from '@/storage/runs';
import type { Run } from '@/sync/runs';

/** The team's runs, `undefined` until Cloud sends them */
export function useRuns(): Run[] | undefined {
	const cloud = useCloudRuns();
	const listing = useListing();
	return cloud && cloudRuns(cloud, listing.data);
}

/** The cameras of the team's videos, for picking a run's video. Empty without storage. */
export function useCameras(): string[] {
	const runs = useRuns() ?? [];
	const cameras = runs.flatMap((run) => run.videos.map((video) => video.camera));
	return [...new Set(cameras)].toSorted((a, b) => a.localeCompare(b));
}

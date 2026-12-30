import { useVisibleEntries } from '@/data/data-store';

/** The names of the visible logs' entries with video, for picking a log's camera */
export function useLogCameras(): string[] {
	const logs = useVisibleEntries();
	const names = new Set<string>();
	for (const { map } of logs) {
		for (const entry of map.values()) {
			if (entry.video) {
				names.add(entry.name);
			}
		}
	}
	return [...names];
}

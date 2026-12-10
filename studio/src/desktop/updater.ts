import { Channel, invoke, Resource } from '@tauri-apps/api/core';
import type { Settings } from '@/settings';

export async function findDesktopUpdate(
	channel: NonNullable<Settings['releaseChannel']>,
	onProgress: (percent: number) => void,
) {
	const update = await invoke<{ rid: number; version: string; downloaded: boolean } | null>('check_release_channel', {
		channel,
	});
	if (!update) {
		return undefined;
	}
	const { rid, version, downloaded } = update;
	return {
		version,
		downloaded,
		close: () => new Resource(rid).close(),
		download: async () => {
			await invoke('download_update', { rid, channel, onProgress: new Channel<number>(onProgress) });
		},
		restart: async () => {
			// Installing waits for the restart, since on Windows the installer closes Studio and reopens it
			await invoke('install_update', { rid });
			await invoke('relaunch');
		},
	};
}

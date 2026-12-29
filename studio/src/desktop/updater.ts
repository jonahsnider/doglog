import { Channel, invoke, Resource } from '@tauri-apps/api/core';
import { gt } from 'semver';
import { installedReleaseChannel, type Settings } from '@/settings';
import { watchRelease } from '@/watch-release';

type ChannelName = NonNullable<Settings['releaseChannel']>;
export type Check = 'cached' | 'manual' | { version: string };

export function watchDesktopRelease(channel: ChannelName, check: (request: Check) => void) {
	if (import.meta.env.DEV) {
		return undefined;
	}
	// A previously downloaded installer is available even if the subscription can't connect.
	check('cached');
	return watchRelease(channel, (version) => {
		if (channel === installedReleaseChannel ? gt(version, STUDIO_VERSION) : version !== STUDIO_VERSION) {
			check({ version });
		}
	});
}

export async function findDesktopUpdate(channel: ChannelName, onProgress: (percent: number) => void, check: Check) {
	const update = await invoke<{ rid: number; version: string; downloaded: boolean } | null>('check_release_channel', {
		channel,
		cachedOnly: check === 'cached',
		version: typeof check === 'object' ? check.version : null,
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

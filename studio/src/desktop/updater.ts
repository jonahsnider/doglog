import { invoke } from '@tauri-apps/api/core';
import { Update } from '@tauri-apps/plugin-updater';
import type { Settings } from '@/settings';

export async function findDesktopUpdate(
	channel: NonNullable<Settings['releaseChannel']>,
	onProgress: (percent: number) => void,
) {
	const metadata = await invoke<ConstructorParameters<typeof Update>[0] | null>('check_release_channel', { channel });
	if (!metadata) {
		return undefined;
	}
	const update = new Update(metadata);
	return {
		version: update.version,
		close: () => update.close(),
		download: async () => {
			let size: number | undefined;
			let downloaded = 0;
			await update.download((event) => {
				switch (event.event) {
					case 'Started':
						size = event.data.contentLength;
						break;
					case 'Progress':
						downloaded += event.data.chunkLength;
						if (size !== undefined && size > 0) {
							// Whole percents, so the UI only redraws when the number it shows changes
							onProgress(Math.min(100, Math.floor((downloaded / size) * 100)));
						}
						break;
					case 'Finished':
						break;
				}
			});
		},
		restart: async () => {
			// Installing waits for the restart, since on Windows the installer closes Studio and reopens it
			await update.install();
			await invoke('relaunch');
		},
	};
}

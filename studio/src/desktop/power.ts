import { detectPlatform } from '@tanstack/react-hotkeys';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { setPlaybackFps } from '@/timeline/timeline';

export async function watchPlaybackFps(): Promise<void> {
	if (detectPlatform() !== 'mac') {
		return;
	}
	await listen<number | null>('playback-fps', ({ payload }) => setPlaybackFps(payload));
	setPlaybackFps(await invoke<number | null>('playback_fps'));
}

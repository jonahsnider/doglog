// A video's poster in the team's storage, see the log-storage spec's videos
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { type StorageClient, StorageError } from '@/storage/client';
import { joinPath } from '@/storage/connection';
import { posterPath } from '@/storage/format';

/** A local video file, from a path in the desktop app or a chosen file in the web app */
export type LocalVideoFile = { localPath?: string; file?: File };

const posterWidth = 640;

/** A URL the page can load a local video from, and how to let it go */
async function localUrl(video: LocalVideoFile): Promise<{ url: string; release: () => void }> {
	if (video.file) {
		// react-doctor-disable-next-line react-doctor/no-create-object-url-without-revoke -- Revoked by `release()`
		const url = URL.createObjectURL(video.file);
		return { url, release: () => URL.revokeObjectURL(url) };
	}
	if (!STUDIO_NATIVE) {
		throw new StorageError('Choose the video file again to upload it.');
	}
	await invoke('allow_video', { path: video.localPath });
	return { url: convertFileSrc(video.localPath!), release: () => {} };
}

/** Matching only needs the duration. Decode a frame when saving the poster during upload. */
async function inspectVideo(
	video: LocalVideoFile,
	poster: boolean,
): Promise<{ duration?: number; poster?: Uint8Array<ArrayBuffer> }> {
	const { url, release } = await localUrl(video);
	const element = document.createElement('video');
	element.muted = true;
	element.preload = poster ? 'auto' : 'metadata';
	element.crossOrigin = 'anonymous';
	let timer: number | undefined;
	try {
		await new Promise<void>((resolve, reject) => {
			timer = window.setTimeout(() => reject(new Error('Video metadata timed out')), 10000);
			element.addEventListener('loadedmetadata', () => resolve(), { once: true });
			element.addEventListener('error', () => reject(new Error("Couldn't read the video")), { once: true });
			element.src = url;
		});
		const duration = Number.isFinite(element.duration) ? element.duration : undefined;
		if (!poster) {
			return { duration };
		}
		// A little way in, past a black first frame. WebKit draws black until the frame is presented, which is later than
		// `seeked`, and a window that isn't shown may never present it, so that's left without a poster.
		const presented = await new Promise<boolean>((resolve) => {
			const timeout = setTimeout(() => resolve(false), 5000);
			element.requestVideoFrameCallback(() => {
				clearTimeout(timeout);
				resolve(true);
			});
			element.currentTime = Math.min(10, (duration ?? 0) / 2);
		});
		if (!presented) {
			return { duration };
		}
		const canvas = document.createElement('canvas');
		canvas.width = posterWidth;
		canvas.height = Math.round((posterWidth * element.videoHeight) / Math.max(element.videoWidth, 1));
		canvas.getContext('2d')!.drawImage(element, 0, 0, canvas.width, canvas.height);
		const blob = await new Promise<Blob | null>((resolve) => {
			canvas.toBlob(resolve, 'image/jpeg', 0.8);
		});
		return { duration, poster: blob ? new Uint8Array(await blob.arrayBuffer()) : undefined };
	} catch {
		return {};
	} finally {
		window.clearTimeout(timer);
		element.removeAttribute('src');
		element.load();
		release();
	}
}

export async function videoDuration(video: LocalVideoFile): Promise<number | undefined> {
	return (await inspectVideo(video, false)).duration;
}

/** Save a frame from an uploaded video as its poster */
export async function writePoster(storage: StorageClient, path: string, video: LocalVideoFile): Promise<void> {
	const { poster } = await inspectVideo(video, true);
	if (poster) {
		await storage.write(posterPath(path), poster, 'image/jpeg');
	}
}

/** Move a video file and its poster into `folder`, returns the video's new path */
export async function moveVideo(
	storage: StorageClient,
	video: { file: string; poster?: string },
	folder: string,
): Promise<string> {
	const moved = joinPath(folder, video.file.split('/').at(-1)!);
	if (moved !== video.file) {
		await storage.rename(video.file, moved);
		if (video.poster !== undefined) {
			await storage.rename(video.poster, posterPath(moved));
		}
	}
	return moved;
}

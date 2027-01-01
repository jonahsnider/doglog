import { logFileExtension } from '@doglog/logs/names';
// File names Studio recognizes in the team's storage, and the names it gives the files it adds there

/** Studio's own files in the root folder, ex. the team's API key, which aren't shown in Files or runs */
const studioFolder = '.doglog';
export const apiKeyPath = `${studioFolder}/api-key`;
export const isStudioFile = (path: string) => path === studioFolder || path.startsWith(`${studioFolder}/`);

const videoExtensions = ['.mp4', '.mov', '.m4v', '.webm', '.mkv'];

export const isVideoFile = (name: string) =>
	videoExtensions.some((extension) => name.toLowerCase().endsWith(extension));
export const isLogFileName = (name: string, extensions: readonly string[] = []) =>
	logFileExtension.test(name) ||
	(!isVideoFile(name) && extensions.some((suffix) => name.toLowerCase().endsWith(suffix.toLowerCase())));
/** Files that can be added to runs: logs and videos */
export const isAddable = (name: string) => isLogFileName(name) || isVideoFile(name);

/** `<video>.jpg`, a frame from the video shown on its run's card */
export const posterPath = (path: string) => `${path}.jpg`;

const pad = (n: number) => String(Math.trunc(n)).padStart(2, '0');

/** Ex. `2027-03-13T16:12:04-07:00`, in the computer's time zone */
export function isoWithOffset(date: Date): string {
	const offset = -date.getTimezoneOffset();
	const sign = offset < 0 ? '-' : '+';
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(
		date.getMinutes(),
	)}:${pad(date.getSeconds())}${sign}${pad(Math.abs(offset) / 60)}:${pad(Math.abs(offset) % 60)}`;
}

/** The day's `Unsorted` folder for videos that aren't linked to a log yet, ex. `2027/2027-03-13/Unsorted` */
export function unsortedFolder(date: Date): string {
	return `${date.getFullYear()}/${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}/Unsorted`;
}

const recordingSuffix = /[ _-]+(\d{4}-\d{2}-\d{2}) at (\d{1,2})\.([0-5]\d)\.([0-5]\d)(?:\s*([AP]M))?$/iu;

export function recordingStart(name: string): number | undefined {
	const parts = recordingSuffix.exec(name.replace(/\.[^.]+$/u, ''));
	if (!parts) {
		return undefined;
	}
	const [, day, hours, minutes, seconds, period] = parts;
	let hour = Number(hours);
	if (period !== undefined) {
		if (hour < 1 || hour > 12) {
			return undefined;
		}
		hour = (hour % 12) + (period.toUpperCase() === 'PM' ? 12 : 0);
	}
	const timestamp = `${day}T${pad(hour)}:${minutes}:${seconds}`;
	const date = new Date(timestamp);
	return isoWithOffset(date).startsWith(timestamp) ? date.getTime() : undefined;
}

/** A camera name from a video's file name, ex. `stands.mp4` is Stands */
export function cameraFromName(name: string, camera?: string): string {
	const base = name.replace(/\.[^.]+$/u, '');
	if (camera !== undefined && camera !== name && camera !== cameraLabel(base)) {
		return camera;
	}
	return cameraLabel(base.replace(recordingSuffix, ''));
}

function cameraLabel(base: string): string {
	const stem = base.replaceAll(/[-_]+/gu, ' ').trim();
	return stem === '' ? 'Video' : stem.charAt(0).toUpperCase() + stem.slice(1);
}

/** The YouTube video ID of a link, ex. `https://youtu.be/abc` */
export function youtubeId(link: string): string | undefined {
	let url: URL;
	try {
		url = new URL(link);
	} catch {
		return undefined;
	}
	const host = url.hostname.replace(/^(?:www|m)\./u, '');
	if (host === 'youtu.be') {
		return url.pathname.slice(1) || undefined;
	}
	if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
		return url.searchParams.get('v') ?? url.pathname.match(/^\/(?:embed|live|shorts)\/([^/]+)/u)?.[1];
	}
	return undefined;
}

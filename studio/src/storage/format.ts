// File names Studio recognizes in the team's storage, and the names it gives the files it adds there

/** Studio's own files in the root folder, ex. the team's API key, which aren't shown in Files or runs */
const studioFolder = '.doglog';
export const apiKeyPath = `${studioFolder}/api-key`;
export const isStudioFile = (path: string) => path === studioFolder || path.startsWith(`${studioFolder}/`);

const videoExtensions = ['.mp4', '.mov', '.m4v', '.webm', '.mkv'];

export const isVideoFile = (name: string) =>
	videoExtensions.some((extension) => name.toLowerCase().endsWith(extension));
export const isLogFileName = (name: string, extensions: readonly string[] = []) =>
	/\.(?:wpilog|wpilogxz|hoot|revlog)$/u.test(name) ||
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

/** A camera name from a video's file name, ex. `stands.mp4` is Stands */
export function cameraFromName(name: string): string {
	const stem = name
		.replace(/\.[^.]+$/u, '')
		.replaceAll(/[-_]+/gu, ' ')
		.trim();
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

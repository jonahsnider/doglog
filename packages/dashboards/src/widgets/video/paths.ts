/** Whether text is an absolute path to a file, ex. `/Users/me/qual12.mp4` or `C:\Videos\qual12.mp4` */
export function isAbsolutePath(text: string): boolean {
	return /^(?:\/|[a-z]:[/\\]|\\\\)/iu.test(text);
}

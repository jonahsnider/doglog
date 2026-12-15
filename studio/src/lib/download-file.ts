/** Start a browser download without opening a save picker. */
export function downloadFile(file: Blob, name: string): void {
	const url = URL.createObjectURL(file);
	const link = document.createElement('a');
	link.href = url;
	link.download = name;
	link.click();
	// Give the browser time to start the download before releasing the URL.
	setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

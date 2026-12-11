import { shareBlob } from '@/ios/native-ui';

/** Start a browser download without opening a save picker. The iOS app shows the share sheet, which saves to Files. */
export function downloadFile(file: Blob, name: string): void {
	if (STUDIO_IOS) {
		void shareBlob(file, name);
		return;
	}
	const url = URL.createObjectURL(file);
	const link = document.createElement('a');
	link.href = url;
	link.download = name;
	link.click();
	// Give the browser time to start the download before releasing the URL.
	setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

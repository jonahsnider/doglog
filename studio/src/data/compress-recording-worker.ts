import { compressRecording } from '@/data/compress-recording';

addEventListener('message', ({ data }: MessageEvent<Blob>) => {
	void compressRecording(data).then(
		(file) => postMessage(file),
		(error: unknown) => postMessage(error instanceof Error ? error.message : String(error)),
	);
});

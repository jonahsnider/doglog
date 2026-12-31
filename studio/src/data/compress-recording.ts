import { compressionStream } from 'compress-utils/zstd/compress';

export function compressRecording(file: Blob): Promise<Blob> {
	// compress-utils maps level 2 on its 1-10 scale to Zstd level 4.
	const stream = file.stream().pipeThrough(compressionStream({ level: 2 }));
	return new Response(stream, { headers: { 'Content-Type': 'application/zstd' } }).blob();
}

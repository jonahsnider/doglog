import { compressGlb, type CompressionStage } from '@/three/compress-glb';

export type CompressionMessage = { stage: CompressionStage } | { bytes: Uint8Array<ArrayBuffer> } | { error: string };

self.addEventListener('message', ({ data }: MessageEvent<ArrayBuffer>) => {
	compressGlb(data, (stage) => postMessage({ stage } satisfies CompressionMessage)).then(
		(bytes) => postMessage({ bytes } satisfies CompressionMessage, { transfer: [bytes.buffer] }),
		(error: unknown) =>
			postMessage({ error: error instanceof Error ? error.message : String(error) } satisfies CompressionMessage),
	);
});

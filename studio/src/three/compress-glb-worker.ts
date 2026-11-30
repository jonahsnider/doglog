import { compressGlb } from '@/three/compress-glb';

export type CompressionResult = { bytes: Uint8Array<ArrayBuffer> } | { error: string };

self.addEventListener('message', ({ data }: MessageEvent<ArrayBuffer>) => {
	compressGlb(data).then(
		(bytes) => postMessage({ bytes } satisfies CompressionResult, { transfer: [bytes.buffer] }),
		(error: unknown) =>
			postMessage({ error: error instanceof Error ? error.message : String(error) } satisfies CompressionResult),
	);
});

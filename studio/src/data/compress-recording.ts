import { compress, init } from '@bokuweb/zstd-wasm';

/** Concatenated Zstd frames let us export a long recording without copying it all into WebAssembly. */
export async function compressRecording(file: Blob): Promise<Blob> {
	await init();
	const frames: Blob[] = [];
	const frameSize = 4 * 1024 * 1024;
	for (let offset = 0; offset < file.size; offset += frameSize) {
		// react-doctor-disable-next-line react-doctor/async-await-in-loop -- Parallel reads would buffer the whole recording.
		const bytes = await file.slice(offset, offset + frameSize).arrayBuffer(); // oxlint-disable-line no-await-in-loop -- Bound memory per frame.
		frames.push(new Blob([compress(new Uint8Array(bytes), 3).slice()]));
	}
	return new Blob(frames, { type: 'application/zstd' });
}

export const sparkStatus = [3, 0xb8, 5, 2, 0x10, 0x27, 0xc8, 0, 0x96, 0x11, 0x2c, 1];
export const revlogHeader = [0, 3, 8, ...new TextEncoder().encode('REVLOG'), 2, 0];

// One CAN batch every 20 ms with eight Spark controllers on bus 0.
export function syntheticRevlog(batches: number) {
	const frame = [0, 0, ...sparkStatus.slice(0, 4), 8, ...sparkStatus.slice(4)];
	const batchSize = 12 + 8 * frame.length;
	const bytes = new Uint8Array(revlogHeader.length + batches * batchSize);
	const view = new DataView(bytes.buffer);
	bytes.set(revlogHeader);
	for (let i = 0; i < batches; i++) {
		const start = revlogHeader.length + i * batchSize;
		bytes.set([0, 6, batchSize - 3], start);
		view.setBigUint64(start + 3, BigInt(i * 20_000), true);
		for (let device = 0; device < 8; device++) {
			const offset = start + 12 + device * frame.length;
			bytes.set(frame, offset);
			bytes[offset + 2] = device + 1;
			view.setInt16(offset + 7, (i + device) % 32768, true);
		}
	}
	return bytes;
}

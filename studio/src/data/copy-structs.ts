/** Copy packed struct payloads from the log into a transferable buffer, skipping headers and padding. */
export function copyStructs(
	input: Uint8Array,
	payloadOffsets: Float64Array | Uint32Array,
	offsets: Uint32Array,
): Uint8Array<ArrayBuffer> {
	const length = offsets.length - 1;
	const bytes = new Uint8Array(offsets[length]!);
	// Copy unaligned words without allocating a subarray per record. Keep NaN payloads bit-exact.
	const source = new DataView(input.buffer, input.byteOffset, input.byteLength);
	const destination = new DataView(bytes.buffer);
	for (let i = 0; i < length; i++) {
		let start = payloadOffsets[i]!;
		let offset = offsets[i]!;
		const end = offsets[i + 1]!;
		for (; offset + 4 <= end; offset += 4, start += 4) {
			destination.setUint32(offset, source.getUint32(start));
		}
		while (offset < end) {
			bytes[offset++] = input[start++]!;
		}
	}

	return bytes;
}

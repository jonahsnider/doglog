/** Offsets are relative to this chunk, so removing an earlier chunk never moves its bytes. */
export type StructChunk = {
	start: number;
	bytes: Uint8Array<ArrayBuffer>;
	offsets: Uint32Array<ArrayBuffer>;
};

/** Find the last chunk starting at or before a sample. Live reads usually hit the last one. */
export function chunkAt(chunks: StructChunk[], index: number): StructChunk {
	let low = 0;
	let high = chunks.length - 1;
	if (index >= chunks[high]!.start) {
		return chunks[high]!;
	}
	while (low < high) {
		const mid = (low + high + 1) >>> 1;
		if (chunks[mid]!.start <= index) {
			low = mid;
		} else {
			high = mid - 1;
		}
	}
	return chunks[low]!;
}

/** Copy only the used part, including when the first few samples have been trimmed. */
export function copyChunk({ start, bytes, offsets }: StructChunk, end: number): StructChunk {
	const first = offsets[0]!;
	const positions = offsets.slice(0, end - start + 1);
	for (let i = 0; i < positions.length; i++) {
		positions[i] = positions[i]! - first;
	}
	return { start, bytes: bytes.slice(first, offsets[end - start]), offsets: positions };
}

export function insertStruct(chunks: StructChunk[], index: number, length: number, payload: Uint8Array): void {
	if (index < length) {
		// Split at a late sample without unpacking the rest of the history.
		const chunk = chunkAt(chunks, index);
		let at = chunks.indexOf(chunk);
		if (index > chunk.start) {
			const split = index - chunk.start;
			chunks.splice(++at, 0, { ...chunk, start: index, offsets: chunk.offsets.subarray(split) });
			chunk.offsets = chunk.offsets.subarray(0, split + 1);
		}
		for (let i = at; i < chunks.length; i++) {
			chunks[i]!.start++;
		}
		chunks.splice(at, 0, {
			start: index,
			bytes: new Uint8Array(payload),
			offsets: new Uint32Array([0, payload.length]),
		});
		return;
	}
	let chunk = chunks.at(-1);
	let local = chunk ? index - chunk.start : 0;
	// Reserve at most 256 samples or roughly 256 KiB. Never retain the incoming NT packet.
	if (!chunk || local + 1 >= chunk.offsets.length || chunk.offsets[local]! + payload.length > chunk.bytes.length) {
		const capacity = Math.max(1, Math.min(256, Math.floor(262_144 / Math.max(1, payload.length))));
		chunk = { start: index, bytes: new Uint8Array(capacity * payload.length), offsets: new Uint32Array(capacity + 1) };
		chunks.push(chunk);
		local = 0;
	}
	const offset = chunk.offsets[local]!;
	chunk.bytes.set(payload, offset);
	chunk.offsets[local + 1] = offset + payload.length;
}

// Identifies a recording by its contents, so it's the same recording once its file is moved, renamed or downloaded again

const blockSize = 4 * 1024 * 1024;
/** Blocks of a recording already in memory to hash at once, each is copied until it's hashed */
const maxPending = 4;
/** Change this with the way recordings are hashed, so IDs saved before never match another recording */
const version = 'r1';

// The browser hashes on its own threads. It can't on insecure pages.
const subtle = globalThis.crypto.subtle as SubtleCrypto | undefined;

/** Hashes a recording in blocks as it's read, without keeping it in memory */
export class RecordingHasher {
	private readonly digests: Promise<ArrayBuffer>[] = [];
	private block?: Uint8Array<ArrayBuffer>;
	private filled = 0;

	push(bytes: Uint8Array): void {
		if (!subtle) {
			return;
		}
		for (let offset = 0; offset < bytes.length;) {
			const part = bytes.subarray(offset, offset + blockSize - this.filled);
			offset += part.length;
			if (part.length === blockSize && part.buffer instanceof ArrayBuffer) {
				this.digest(new Uint8Array(part.buffer, part.byteOffset, blockSize));
				continue;
			}
			this.block ??= new Uint8Array(blockSize);
			this.block.set(part, this.filled);
			this.filled += part.length;
			if (this.filled === blockSize) {
				this.digest(this.block);
				this.filled = 0;
			}
		}
	}

	/** `digest()` copies the block before it returns, so the block can be filled again */
	private digest(block: Uint8Array<ArrayBuffer>): void {
		const digest = subtle!.digest('SHA-256', block);
		// Reported by `finish()`, which isn't called for a recording that couldn't be read
		digest.catch(() => {});
		this.digests.push(digest);
	}

	/** Wait for the block hashed `maxPending` blocks ago */
	async settle(): Promise<void> {
		await this.digests.at(-maxPending);
	}

	/** The recording's ID, `undefined` when this page can't hash it */
	async finish(): Promise<string | undefined> {
		if (!subtle) {
			return undefined;
		}
		if (this.block && this.filled > 0) {
			this.digest(this.block.subarray(0, this.filled));
			this.filled = 0;
		}
		const digests = new Uint8Array(await new Blob(await Promise.all(this.digests)).arrayBuffer());
		const root = new Uint8Array(await subtle.digest('SHA-256', digests));
		return `${version}-${Array.from(root, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
	}
}

/** The ID of a recording in memory, `undefined` if its buffer was transferred before it was hashed */
export async function identifyBytes(bytes: Uint8Array): Promise<string | undefined> {
	const hasher = new RecordingHasher();
	const { length } = bytes;
	for (let offset = 0; offset < length; offset += blockSize) {
		if (bytes.length !== length) {
			return undefined;
		}
		hasher.push(bytes.subarray(offset, offset + blockSize));
		await hasher.settle(); // oxlint-disable-line no-await-in-loop -- Limits how many blocks are copied at once
	}
	return hasher.finish();
}

/** The ID of a file an extension's parser reads itself */
export async function identifyFile(file: File): Promise<string | undefined> {
	const hasher = new RecordingHasher();
	const reader = file.stream().getReader();
	// oxlint-disable no-await-in-loop -- Chunks are read in order
	for (let step = await reader.read(); !step.done; step = await reader.read()) {
		hasher.push(step.value);
		await hasher.settle();
	}
	// oxlint-enable no-await-in-loop
	return hasher.finish();
}

/**
 * Pass a download through to an extension's parser. `id` resolves once the parser read all of it, a parser that stops
 * early leaves the recording without an ID instead of downloading the rest.
 */
export function identifyStream(stream: ReadableStream<Uint8Array<ArrayBuffer>>): {
	stream: ReadableStream<Uint8Array<ArrayBuffer>>;
	id: () => Promise<string | undefined>;
} {
	const hasher = new RecordingHasher();
	let ended = false;
	return {
		stream: stream.pipeThrough(
			new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
				transform(chunk, target) {
					hasher.push(chunk);
					target.enqueue(chunk);
				},
				flush() {
					ended = true;
				},
			}),
		),
		id: () => (ended ? hasher.finish() : Promise.resolve(undefined)),
	};
}

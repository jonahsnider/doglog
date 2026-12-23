import { hasWpilogMagic, hasRevlogHeader } from '@/data/fetch-log';

type Stream = ReadableStream<Uint8Array<ArrayBuffer>>;

/** Replay bytes inspected during detection once, without teeing an unbounded download. */
async function peek(stream: Stream, length: number, signal: AbortSignal) {
	const reader = stream.getReader();
	const chunks: Uint8Array<ArrayBuffer>[] = [];
	let size = 0;
	const cancel = () => {
		void reader.cancel().catch(() => {});
	};
	signal.addEventListener('abort', cancel, { once: true });
	while (size < length) {
		const result = await reader.read(); // oxlint-disable-line no-await-in-loop
		signal.throwIfAborted();
		if (result.done) {
			break;
		}
		chunks.push(result.value);
		size += result.value.length;
	}
	const prefix = new Uint8Array(Math.min(length, size));
	let offset = 0;
	for (const chunk of chunks) {
		prefix.set(chunk.subarray(0, length - offset), offset);
		offset += chunk.length;
	}
	const input = new ReadableStream<Uint8Array<ArrayBuffer>>({
		start(controller) {
			for (const chunk of chunks) {
				controller.enqueue(chunk);
			}
		},
		async pull(controller) {
			const result = await reader.read();
			if (result.done) {
				controller.close();
			} else {
				controller.enqueue(result.value);
			}
		},
		cancel: (reason) => reader.cancel(reason),
	});
	return { input, prefix };
}

export async function probeRecording(
	name: string,
	source: File | Stream,
	prefixes: (number | null)[],
	signal: AbortSignal,
) {
	const length = prefixes.reduce<number>((max, n) => Math.max(max, n ?? 0), 24);
	const { input, prefix } =
		source instanceof File
			? { input: source, prefix: new Uint8Array(await source.slice(0, length).arrayBuffer()) }
			: await peek(source, length, signal);
	if (prefix.length === 0) {
		throw new Error("It's empty.");
	}
	const format = hasWpilogMagic(prefix)
		? ('wpilog' as const)
		: /\.revlog$/iu.test(name) || hasRevlogHeader(prefix)
			? ('revlog' as const)
			: undefined;
	let complete: Promise<File> | undefined;
	function file() {
		complete ??=
			input instanceof File
				? Promise.resolve(input)
				: new Response(input).blob().then((blob) => new File([blob], name));
		return complete;
	}
	// A complete-file detector may already have consumed and locked the stream.
	return { prefix, contents: () => complete ?? input, file, format };
}

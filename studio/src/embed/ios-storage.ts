import { decode, encodeBase64 } from './ios-socket';

declare const webkit: { messageHandlers: { storage: { postMessage(input: object): Promise<unknown> } } };

export async function storageRequest<T>(action: string, input: object, signal?: AbortSignal): Promise<T> {
	const id = crypto.randomUUID();
	// oxlint-disable-next-line unicorn/require-post-message-target-origin -- Native script handler
	const send = (message: object) => webkit.messageHandlers.storage.postMessage({ id, ...message });
	const cancel = () => void send({ action: 'cancel', sftp: action === 'upload' });
	signal?.throwIfAborted();
	signal?.addEventListener('abort', cancel, { once: true });
	try {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Reply type is determined by the native operation.
		const result = (await send({ action, ...input })) as T;
		signal?.throwIfAborted();
		return result;
	} finally {
		signal?.removeEventListener('abort', cancel);
	}
}

export async function storageFetch(request: Request) {
	const body = request.body ? encodeBase64(new Uint8Array(await request.arrayBuffer())) : undefined;
	const result = await storageRequest<{ status: number; headers: Record<string, string>; body: string }>(
		'http',
		{
			url: request.url,
			method: request.method,
			headers: Object.fromEntries(request.headers),
			...(body !== undefined && { body }),
		},
		request.signal,
	);
	return new Response(result.body ? decode(result.body) : null, { status: result.status, headers: result.headers });
}

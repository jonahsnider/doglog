import { encodeBase64 } from './ios-socket';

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

export type StorageBody = { token: string; size: number };

export async function storageBytes(body: StorageBody, signal?: AbortSignal) {
	const response = await fetch(`/storage/${body.token}`, { signal, cache: 'no-store' });
	const bytes = await response.arrayBuffer();
	if (!response.ok || bytes.byteLength !== body.size) {
		throw new Error('Studio couldn’t read the downloaded file.');
	}
	return bytes;
}

export async function storageFetch(request: Request) {
	const body = request.body ? encodeBase64(new Uint8Array(await request.arrayBuffer())) : undefined;
	const result = await storageRequest<{ status: number; headers: Record<string, string>; body: StorageBody }>(
		'http',
		{
			url: request.url,
			method: request.method,
			headers: Object.fromEntries(request.headers),
			...(body !== undefined && { body }),
		},
		request.signal,
	);
	const bytes = await storageBytes(result.body, request.signal);
	return new Response(bytes.byteLength ? bytes : null, { status: result.status, headers: result.headers });
}

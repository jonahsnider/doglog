import { createStore, get, set, del } from 'idb-keyval';
import * as z from 'zod';
import type { Json, StorageRequest, StorageReply } from '../../../packages/extension-sdk/src/storage';

const store = createStore('doglog-extension-data', 'values');
const requestSchema = z.discriminatedUnion('action', [
	z.strictObject({ action: z.enum(['get', 'delete']), key: z.string() }),
	z.strictObject({ action: z.literal('set'), key: z.string(), value: z.json() }),
]) satisfies z.ZodType<StorageRequest>;

async function execute(extensionId: string, request: StorageRequest) {
	const key = [extensionId, request.key];
	switch (request.action) {
		case 'get':
			return get<Json>(key, store);
		case 'set':
			await set(key, request.value, store);
			break;
		case 'delete':
			await del(key, store);
			break;
	}
	return undefined;
}

export async function replyStorage(extensionId: string, request: unknown, reply: unknown) {
	if (!(reply instanceof MessagePort)) {
		return;
	}
	let result: StorageReply;
	try {
		result = { value: await execute(extensionId, requestSchema.parse(request)) };
	} catch (error) {
		result = { error: error instanceof Error ? error.message : String(error) };
	}
	reply.postMessage(result, []);
	reply.close();
}

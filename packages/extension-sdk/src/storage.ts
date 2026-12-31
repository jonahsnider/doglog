export type Json = string | number | boolean | null | Json[] | { [name: string]: Json };
export type StorageRequest = { action: 'get' | 'delete'; key: string } | { action: 'set'; key: string; value: Json };
export type StorageReply = { value: Json | undefined } | { error: string };

export interface ExtensionStorage {
	get(key: string): Promise<Json | undefined>;
	set(key: string, value: Json): Promise<void>;
	delete(key: string): Promise<void>;
}

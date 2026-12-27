import { storageConnection } from '@doglog/dashboards/agent/cloud-commands';
import { base64ToUint8Array } from 'uint8array-extras';
import * as z from 'zod';
import { sharingPrefix } from '@/sharing/topics';

export const credentials = z.object({
	linkId: z.string(),
	teamId: z.string(),
	epoch: z.number(),
	zone: z.string(),
	storage: storageConnection.optional(),
	signalKey: z.string().optional(),
});
export const offer = z.object({ hash: z.string().regex(/^[0-9a-f]{64}$/u), key: z.string() });
export const provisionTopic = (robot: string) => `${sharingPrefix}systemcore/${robot}/`;
export const rsa = { name: 'RSA-OAEP', hash: 'SHA-256' };

// Only the advertised installation can open this envelope, including on encrypted teams.
export async function seal(key: string, settings: z.infer<typeof credentials>) {
	const publicKey = await crypto.subtle.importKey('spki', base64ToUint8Array(key), rsa, false, ['encrypt']);
	const raw = crypto.getRandomValues(new Uint8Array(32));
	const aes = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const [body, wrapped] = await Promise.all([
		crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, new TextEncoder().encode(JSON.stringify(settings))),
		crypto.subtle.encrypt(rsa, publicKey, raw),
	]);
	const bytes = new Uint8Array(wrapped.byteLength + iv.length + body.byteLength);
	bytes.set(new Uint8Array(wrapped));
	bytes.set(iv, wrapped.byteLength);
	bytes.set(new Uint8Array(body), wrapped.byteLength + iv.length);
	return bytes.buffer;
}

export async function unseal(key: CryptoKey, bytes: ArrayBuffer) {
	const raw = await crypto.subtle.decrypt(rsa, key, bytes.slice(0, 256));
	const aes = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
	const body = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(256, 268) }, aes, bytes.slice(268));
	return credentials.parse(JSON.parse(new TextDecoder().decode(body)));
}

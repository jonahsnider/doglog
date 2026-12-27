import { base64ToUint8Array, uint8ArrayToBase64 } from 'uint8array-extras';
function label(teamId: string, purpose: string) {
	return new TextEncoder().encode(JSON.stringify(['doglog-team-secret-v1', teamId, purpose]));
}

function importSecret(secret: string) {
	return crypto.subtle.importKey('raw', base64ToUint8Array(secret), 'HKDF', false, ['deriveBits', 'deriveKey']);
}

export async function systemcoreSecret(teamId: string, secret: string, linkId: string, epoch: number) {
	const bits = await crypto.subtle.deriveBits(
		{
			name: 'HKDF',
			hash: 'SHA-256',
			salt: new Uint8Array(32),
			info: label(teamId, `systemcore:${linkId}:${epoch}`),
		},
		await importSecret(secret),
		256,
	);
	return uint8ArrayToBase64(new Uint8Array(bits), { urlSafe: true });
}
/**
 * How a team's dashboard updates and storage connection are sent to Cloud: readable, or encrypted with the team secret.
 * `epoch` is the team's, Cloud refuses what's sent under an earlier one.
 */
export interface TeamCodec {
	epoch: number;
	encrypted: boolean;
	/** `purpose` names what's encoded, ex. `dashboard:<id>`, so it can't be passed off as something else */
	encode(purpose: string, bytes: Uint8Array): Promise<{ iv?: ArrayBuffer; data: ArrayBuffer }>;
	decode(purpose: string, encoded: { iv: ArrayBuffer | null; data: ArrayBuffer }): Promise<Uint8Array<ArrayBuffer>>;
}

export function plainCodec(epoch: number): TeamCodec {
	return {
		epoch,
		encrypted: false,
		encode: (_purpose, bytes) => Promise.resolve({ data: new Uint8Array(bytes).buffer }),
		decode: (_purpose, { iv, data }) =>
			iv === null ? Promise.resolve(new Uint8Array(data)) : Promise.reject(new Error('This update is encrypted.')),
	};
}

export async function secretCodec(teamId: string, secret: string, epoch: number): Promise<TeamCodec> {
	const key = await crypto.subtle.deriveKey(
		{ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: label(teamId, 'key') },
		await importSecret(secret),
		{ name: 'AES-GCM', length: 256 },
		false,
		['encrypt', 'decrypt'],
	);
	return {
		epoch,
		encrypted: true,
		encode: async (purpose, bytes) => {
			const iv = crypto.getRandomValues(new Uint8Array(12));
			const additionalData = label(teamId, purpose);
			const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, new Uint8Array(bytes));
			return { iv: iv.buffer, data };
		},
		decode: async (purpose, { iv, data }) => {
			if (iv === null) {
				throw new Error('This update isn’t encrypted.');
			}
			const additionalData = label(teamId, purpose);
			return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData }, key, data));
		},
	};
}

/** What Cloud keeps to tell whether a device's secret is the current one. It can't be used to decrypt anything. */
export async function secretCheck(teamId: string, secret: string): Promise<ArrayBuffer> {
	return crypto.subtle.deriveBits(
		{ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: label(teamId, 'check') },
		await importSecret(secret),
		256,
	);
}

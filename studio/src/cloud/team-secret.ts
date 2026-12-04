// A team that turns on end-to-end encryption encrypts its Cloud dashboards and storage connection with a team secret
// only its members' devices have, see the team-secret spec. Kept free of Convex imports like `./session`.
import { createAtom } from '@tanstack/store';
import { areUint8ArraysEqual, base64ToUint8Array, uint8ArrayToBase64 } from 'uint8array-extras';
import * as z from 'zod';
import { createPersistedAtom } from '@/lib/persisted-store';

const secretPattern = /^[\w-]{43}$/u;

/**
 * The team secret on this device, as base64url. Deleted on sign-out, when leaving the team, and when the team stops
 * using end-to-end encryption or replaces it. Shared by every window.
 */
export const teamSecretStore = createPersistedAtom(
	'cloud-team-secret',
	z
		.object({ teamId: z.string(), secret: z.string().regex(secretPattern) })
		.nullable()
		.catch(null),
	null,
);

export function createTeamSecret(): string {
	return uint8ArrayToBase64(crypto.getRandomValues(new Uint8Array(32)), { urlSafe: true });
}

function label(teamId: string, purpose: string) {
	return new TextEncoder().encode(JSON.stringify(['doglog-team-secret-v1', teamId, purpose]));
}

function importSecret(secret: string) {
	return crypto.subtle.importKey('raw', base64ToUint8Array(secret), 'HKDF', false, ['deriveBits', 'deriveKey']);
}

/** What Cloud keeps to tell whether a device's secret is the current one. It can't be used to decrypt anything. */
export async function secretCheck(teamId: string, secret: string): Promise<ArrayBuffer> {
	return crypto.subtle.deriveBits(
		{ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: label(teamId, 'check') },
		await importSecret(secret),
		256,
	);
}

export async function isCurrentSecret(teamId: string, secret: string, check: ArrayBuffer): Promise<boolean> {
	return areUint8ArraysEqual(await secretCheck(teamId, secret), check);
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

/**
 * How this device sends the team's Cloud dashboards and storage connection, `needs-secret` when the team uses
 * end-to-end encryption and this device doesn't have the current secret, or `undefined` while checking
 */
export const teamCodecStore = createAtom<TeamCodec | 'needs-secret' | undefined>(undefined);

/**
 * An Add a device link, or an invite link with the secret. The secret is in the fragment, which browsers don't send to
 * the server.
 */
export function secretLink(origin: string, secret: string, invite?: string): string {
	const url = new URL('/cloud', origin);
	if (invite !== undefined) {
		url.searchParams.set('invite', invite);
	}
	url.hash = new URLSearchParams({ secret }).toString();
	return url.href;
}

/** The secret in a link's fragment, ex. `#secret=...` */
export function linkSecret(hash: string): string | undefined {
	const secret = new URLSearchParams(hash.replace(/^#/u, '')).get('secret');
	return secret !== null && secretPattern.test(secret) ? secret : undefined;
}

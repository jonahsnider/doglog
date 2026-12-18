// A team that turns on end-to-end encryption encrypts its Cloud dashboards and storage connection with a team secret
// only its members' devices have, see the team-secret spec. Kept free of Convex imports like `./session`.
import { createAtom } from '@tanstack/store';
import { areUint8ArraysEqual, base64ToUint8Array, uint8ArrayToBase64 } from 'uint8array-extras';
import * as z from 'zod';
import { createPersistedAtom, readStorage, removeStorage } from '@/lib/persisted-store';

const secretPattern = /^[\w-]{43}$/u;

const secretKey = 'cloud-team-secret';
const storedSecret = z
	.object({ teamId: z.string(), epoch: z.number().optional(), secret: z.string().regex(secretPattern) })
	.nullable()
	.catch(null);
type StoredSecret = z.infer<typeof storedSecret>;

/**
 * The team secret on this device, as base64url. Deleted on sign-out, when leaving the team, and when the team stops
 * using end-to-end encryption or replaces it. Shared by every window.
 */
export const teamSecretStore = createPersistedAtom(secretKey, storedSecret, null, { saveInitial: false });

// Signing out or leaving the team cancels saves waiting for another window.
let session = 0;
export function clearTeamSecret() {
	session++;
	return navigator.locks.request(secretKey, () => {
		// If a storage event is pending, setting an already empty atom would leave the key on disk.
		if (teamSecretStore.get() === null) {
			removeStorage(secretKey);
		} else {
			teamSecretStore.set(null);
		}
	});
}

// Serialize writes across windows. A storage event can still be queued when Cloud reports a new epoch.
export function saveTeamSecret(teamId: string, epoch: number, secret: string | null) {
	const started = session;
	return navigator.locks.request(secretKey, () => {
		if (started !== session) {
			return;
		}
		const saved = storedSecret.parse(readStorage(secretKey));
		if (saved?.teamId === teamId && saved.epoch !== undefined && saved.epoch > epoch) {
			return;
		}
		teamSecretStore.set(secret === null ? null : { teamId, epoch, secret });
	});
}

export function discardTeamSecret(stored: StoredSecret) {
	return navigator.locks.request(secretKey, () => {
		const saved = storedSecret.parse(readStorage(secretKey));
		if (teamSecretStore.get() === stored && (!saved || saved.secret === stored?.secret)) {
			teamSecretStore.set(null);
		}
	});
}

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

/** Decide whether this window can use the stored secret or should remove it. */
export async function resolveTeamAccess(teamId: string, epoch: number, check: string | null, stored: StoredSecret) {
	// Another window can save a new secret before this window sees the corresponding Cloud update.
	// Older Studio versions saved no epoch, so those secrets still go through the usual check.
	if (stored?.teamId === teamId && stored.epoch !== undefined && stored.epoch > epoch) {
		return undefined;
	}
	const secret = stored?.teamId === teamId ? stored.secret : undefined;
	if (check === null) {
		return { codec: plainCodec(epoch), discardSecret: stored !== null };
	}
	if (secret === undefined || !(await isCurrentSecret(teamId, secret, base64ToUint8Array(check).buffer))) {
		return { codec: 'needs-secret' as const, discardSecret: stored !== null };
	}
	return { codec: await secretCodec(teamId, secret, epoch), discardSecret: false };
}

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

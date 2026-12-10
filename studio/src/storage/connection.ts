// A team's storage connection, see the log-storage spec. Admins set it up on the Cloud page, and every member's Studio
// gets it from Cloud, encrypted with the team secret when the team uses end-to-end encryption.
// The schema is in agent commands, which change connections too.
import { type s3Providers, type StorageConnection, storageConnection } from '@doglog/dashboards/agent/cloud-commands';
import type { TeamCodec } from '@/cloud/team-secret';

export type { StorageConnection } from '@doglog/dashboards/agent/cloud-commands';
export type S3Provider = (typeof s3Providers)[number];
export type S3Connection = Extract<StorageConnection, { kind: 's3' }>;
export type SftpConnection = Extract<StorageConnection, { kind: 'sftp' }>;

/** A connection as Cloud keeps it, see `cloud/convex/storage.ts` */
export type StoredConnection = { connection: string } | { iv: ArrayBuffer; ciphertext: ArrayBuffer };

export async function encodeConnection(codec: TeamCodec, connection: StorageConnection): Promise<StoredConnection> {
	const json = JSON.stringify(connection);
	if (!codec.encrypted) {
		return { connection: json };
	}
	const { iv, data } = await codec.encode('storage', new TextEncoder().encode(json));
	return { iv: iv!, ciphertext: data };
}

export async function decodeConnection(codec: TeamCodec, stored: StoredConnection): Promise<StorageConnection> {
	const json =
		'connection' in stored
			? stored.connection
			: new TextDecoder().decode(await codec.decode('storage', { iv: stored.iv, data: stored.ciphertext }));
	return storageConnection.parse(JSON.parse(json));
}

/** What each S3-compatible provider needs, and how Studio fills in the rest */
export const s3Presets: Record<S3Provider, { label: string; region: string; endpointHint: string }> = {
	r2: { label: 'Cloudflare R2', region: 'auto', endpointHint: 'Account ID, ex. 023e105f4ecef8ad9ca31a8372d0c353' },
	b2: { label: 'Backblaze B2', region: 'us-west-004', endpointHint: 'Region, ex. us-west-004' },
	aws: { label: 'Amazon S3', region: 'us-east-1', endpointHint: 'Region, ex. us-east-1' },
	gcs: { label: 'Google Cloud Storage', region: 'auto', endpointHint: '' },
	other: { label: 'Other S3-compatible', region: 'us-east-1', endpointHint: 'Endpoint, ex. https://nas.local:9000' },
};

/** The endpoint a provider's preset field fills in: R2's account ID, B2's region, or a whole endpoint for others */
export function presetEndpoint(provider: S3Provider, value: string): { endpoint: string; region: string } {
	const trimmed = value.trim();
	switch (provider) {
		case 'r2': {
			return { endpoint: `https://${trimmed}.r2.cloudflarestorage.com`, region: 'auto' };
		}
		case 'b2': {
			return { endpoint: `https://s3.${trimmed}.backblazeb2.com`, region: trimmed };
		}
		case 'aws': {
			return { endpoint: `https://s3.${trimmed}.amazonaws.com`, region: trimmed };
		}
		case 'gcs': {
			return { endpoint: 'https://storage.googleapis.com', region: 'auto' };
		}
		default: {
			// Scheme-less hosts are HTTPS, like opening a log from a URL
			return { endpoint: /^https?:\/\//iu.test(trimmed) ? trimmed : `https://${trimmed}`, region: 'us-east-1' };
		}
	}
}

/** The storage kind's name, ex. Cloudflare R2 */
export function connectionKind(connection: StorageConnection): string {
	return connection.kind === 'sftp' ? 'SFTP' : s3Presets[connection.provider].label;
}

/** Whether a browser can reach the storage: S3-compatible storage at an HTTPS address that isn't on the local network */
export function reachableFromWeb(connection: StorageConnection): boolean {
	if (connection.kind === 'sftp') {
		return false;
	}
	let url: URL;
	try {
		url = new URL(connection.endpoint);
	} catch {
		return false;
	}
	const host = url.hostname;
	const local =
		host === 'localhost' ||
		host.endsWith('.local') ||
		/^(?:10|127)\./u.test(host) ||
		host.startsWith('192.168.') ||
		/^172\.(?:1[6-9]|2\d|3[01])\./u.test(host) ||
		/^\[?(?:fc|fd|fe80)/iu.test(host);
	return url.protocol === 'https:' && !local;
}

/** A folder path relative to the root, joined with `/`, without empty parts */
export function joinPath(...parts: string[]): string {
	return parts
		.flatMap((part) => part.split('/'))
		.filter(Boolean)
		.join('/');
}

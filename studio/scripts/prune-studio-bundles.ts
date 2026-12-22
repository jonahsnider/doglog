import Cloudflare from 'cloudflare';
import type { ObjectListResponse } from 'cloudflare/resources/r2/buckets/objects';
import * as z from 'zod';

const bundleMaxAgeMs = 7 * 24 * 60 * 60 * 1000;
// Let cached copies of the previous manifest (max-age=300) expire before pruning.
const manifestCacheGraceMs = 10 * 60 * 1000;

const channelSchema = z.enum(['dev', 'nightly']);
const apiTokenSchema = z.string().min(1);
const manifestSchema = z.object({ platforms: z.record(z.string(), z.object({ url: z.url() })) });
const deleteResultSchema = z.object({ success: z.literal(true) });

function buildPath(key: string) {
	return key.slice(0, key.lastIndexOf('/'));
}

async function prune() {
	const channel = channelSchema.parse(process.env['CHANNEL']);
	const apiToken = apiTokenSchema.parse(process.env['CLOUDFLARE_API_TOKEN']);
	const client = new Cloudflare({ apiToken });
	const {
		result: [account, ...others],
	} = await client.accounts.list();
	if (!account || account.id === '' || others.length > 0) {
		throw new Error('Expected the token to have access to exactly one Cloudflare account');
	}
	const bucket = 'doglog-updates';
	const prefix = `studio/${channel}/`;
	const manifestKey = `${prefix}latest.json`;
	const bundleKey = new RegExp(
		String.raw`^${prefix}\d+\.\d+\.\d+(?:-${channel}\.\d+)?/\d+(?:-\d+)?/[^/]+\.(?:app\.tar\.gz|dmg|exe|AppImage|deb)$`,
		'u',
	);
	const cutoff = Date.now() - bundleMaxAgeMs;
	const expired: string[] = [];
	let manifest: ObjectListResponse | undefined;
	for await (const object of client.r2.buckets.objects.list(bucket, {
		account_id: account.id,
		prefix,
		per_page: 1000,
	})) {
		const { key = '', last_modified: modified = '' } = object;
		if (key === '') {
			throw new Error(`Missing object key in ${prefix}`);
		}
		if (key === manifestKey) {
			manifest = object;
		} else if (bundleKey.test(key) && Date.parse(modified) < cutoff) {
			expired.push(key);
		}
	}
	if (expired.length === 0) {
		return;
	}

	// The object endpoints require literal slashes between key segments.
	const objectPath = (key: string) =>
		`/accounts/${account.id}/r2/buckets/${bucket}/objects/${key
			.split('/')
			.map((segment) => encodeURIComponent(segment))
			.join('/')}`;
	const liveBuilds = new Set<string>();
	if (manifest) {
		const modified = Date.parse(manifest.last_modified ?? '');
		if ((manifest.etag ?? '') === '' || !Number.isFinite(modified)) {
			throw new Error(`Missing or invalid metadata for ${manifestKey}`);
		}
		if (modified >= Date.now() - manifestCacheGraceMs) {
			return;
		}
		const response = await client.get(objectPath(manifestKey)).asResponse();
		// R2 can return a weak ETag for the same manifest listed with a bare hash.
		const etag = response.headers.get('etag')?.replace(/^W\//u, '');
		if (etag !== `"${manifest.etag}"`) {
			console.log(`Skipping ${channel}: its manifest changed while listing bundles.`);
			return;
		}
		const entries = Object.values(manifestSchema.parse(await response.json()).platforms);
		if (entries.length === 0) {
			throw new Error(`No platforms in ${manifestKey}`);
		}
		for (const { url } of entries) {
			const asset = new URL(url);
			const key = decodeURIComponent(asset.pathname).slice(1);
			if (asset.origin === 'https://updates.doglog.dev' && bundleKey.test(key)) {
				liveBuilds.add(buildPath(key));
			}
		}
	}

	for (const key of expired) {
		if (!liveBuilds.has(buildPath(key))) {
			// eslint-disable-next-line no-await-in-loop -- Stop on a failed deletion and avoid a burst of requests.
			deleteResultSchema.parse(await client.delete(objectPath(key)));
			console.log(`Pruned ${key}`);
		}
	}
}

await prune();

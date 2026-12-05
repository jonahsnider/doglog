// Runs a local Convex backend for this worktree, with the dashboard sync Worker and Studio's dev server connected to it,
// and a local S3 server to connect as a team's storage. The first run creates the deployment in `.convex` and
// `.env.local`, later runs reuse it. Storage files are in `.convex/s3`, see `seed-storage.ts`.
//
// The local deployment's environment variables are the only configuration: the Worker gets the secret it shares with
// Convex from there when it starts.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseEnv } from 'node:util';
import { execa } from 'execa';
import getPort from 'get-port';

const cloud = path.join(import.meta.dirname, '..');
// Stops every process, which ends this script
const stop = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM']) {
	process.on(signal, () => stop.abort());
}
const run = execa({ stdio: 'inherit', preferLocal: true, cancelSignal: stop.signal });
const convexCli = execa({ cwd: cloud, preferLocal: true, stderr: 'inherit' });
const portless = (...args: string[]) =>
	execa('pnpm', ['--filter', '@doglog/studio', 'exec', 'portless', ...args]).then(({ stdout }) => stdout.trim());

/** What `convex dev` writes each time it starts */
function convexEnv(): Record<string, string | undefined> {
	try {
		return parseEnv(readFileSync(path.join(cloud, '.env.local'), 'utf8'));
	} catch {
		return {};
	}
}

const configured = convexEnv()['CONVEX_DEPLOYMENT'];
if (configured !== undefined && !/^(?:anonymous|local):/u.test(configured)) {
	console.error(
		`cloud/.env.local uses the ${configured} deployment, not a local one. Move it away to run a local backend.`,
	);
	process.exit(1);
}
if (configured === undefined) {
	console.log('Creating a local deployment. Its first push fails until its environment variables are set below.');
}

const convex = run('convex', ['dev'], { cwd: cloud, env: { CONVEX_AGENT_MODE: 'anonymous' } });

/** `convex dev` writes the URL each time it starts, and serves it once the backend starts */
async function convexUrl(): Promise<string> {
	for (;;) {
		const env = convexEnv();
		// Named after the framework `convex dev` finds in package.json when it creates the file, so older files use VITE_
		const url = env['CONVEX_URL'] ?? env['VITE_CONVEX_URL'];
		// oxlint-disable-next-line no-await-in-loop -- Polled until the backend starts
		if (url !== undefined && (await fetch(`${url}/version`).catch(() => undefined))?.ok) {
			return url;
		}
		// oxlint-disable-next-line no-await-in-loop
		await sleep(500);
	}
}
const url = await Promise.race([
	convexUrl(),
	convex.then(() => {
		throw new Error('convex dev stopped before the backend started.');
	}),
]);

// Ex. `https://my-worktree.doglog.studio.localhost`
const studioOrigin = await portless('get', 'doglog.studio');
// Prefers the same port each run, so the URL Convex calls rarely changes
const syncPort = await getPort({ port: 8787, host: '127.0.0.1' });
const { stdout: names } = await convexCli('convex', ['env', 'list', '--names-only']);
const existing = new Set(names.split(/\s+/u));
// Only missing variables are filled in, so restarting doesn't replace ones set by hand
const defaults = {
	STUDIO_ORIGIN: studioOrigin,
	DASHBOARD_SYNC_SECRET: randomBytes(32).toString('base64url'),
	// Apple and Google sign-in can't redirect to a local backend, use a passkey instead
	AUTH_APPLE_CLIENT_ID: 'unused',
	AUTH_APPLE_TEAM_ID: 'unused',
	AUTH_APPLE_KEY_ID: 'unused',
	AUTH_APPLE_PRIVATE_KEY: 'unused',
	AUTH_GOOGLE_CLIENT_ID: 'unused',
	AUTH_GOOGLE_CLIENT_SECRET: 'unused',
};
const variables = {
	...Object.fromEntries(Object.entries(defaults).filter(([name]) => !existing.has(name))),
	DASHBOARD_SYNC_URL: `http://127.0.0.1:${syncPort}`,
};
console.log(`Setting ${Object.keys(variables).join(', ')} on the local deployment`);
// `convex dev` retries its push once they're set
await convexCli('convex', ['env', 'set', '--force'], {
	input: Object.entries(variables)
		.map(([name, value]) => `${name}=${value}\n`)
		.join(''),
});
const { stdout: syncSecret } = await convexCli('convex', ['env', 'get', 'DASHBOARD_SYNC_SECRET']);

// The S3 server, at an HTTPS address that isn't on the local network, since the web app only reaches storage like that
const s3Port = await getPort({ host: '127.0.0.1' });
const bucket = 'logs';
const [accessKey, secretKey] = ['doglog', 'doglog-local'];
const s3Data = path.join(cloud, '.convex', 's3');
mkdirSync(path.join(s3Data, bucket), { recursive: true });
const s3 = run`mise exec -- versitygw --access ${accessKey} --secret ${secretKey} --port 127.0.0.1:${s3Port} --cors-allow-origin * posix ${s3Data}`;
const s3Name = `s3.${new URL(studioOrigin).hostname.replace(/\.localhost$/u, '')}`;
await portless('alias', s3Name, String(s3Port));
console.log(`
Local storage, connect it from the Cloud page as Other S3-compatible:
  Endpoint:          https://${s3Name}.localhost
  Bucket:            ${bucket}
  Access key ID:     ${accessKey}
  Secret access key: ${secretKey}
Run \`pnpm seed:storage\` in cloud to add generated logs to it.
`);

// Set explicitly, since the environment can already export another deployment's URL
const worker = run('vp', ['dev', '--host', '127.0.0.1', '--port', String(syncPort), '--strictPort'], {
	cwd: path.join(cloud, 'worker'),
	env: { DASHBOARD_SYNC_SECRET: syncSecret, VITE_CONVEX_URL: url },
});
const studio = run('pnpm', ['dev'], { cwd: path.join(cloud, '..', 'studio'), env: { VITE_CONVEX_URL: url } });

// Stopping one stops everything, so a broken backend doesn't leave Studio running against it
const children = [convex, s3, worker, studio];
await Promise.race(children.map((child) => child.catch(() => undefined)));
stop.abort();
await Promise.allSettled(children);
await portless('alias', '--remove', s3Name);

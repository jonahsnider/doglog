// Deploys the dashboard sync Worker for the Convex dev deployment in `.env.local`, as `doglog-cloud-dev` on workers.dev,
// and points the deployment at it. There's one dev Worker, so deploying it for another dev deployment moves it there.
//
// Void has no named environments, so the dev Worker has its own lock file, `worker/void.dev.lock.json`, swapped in
// while Void runs, and `DOGLOG_DEV_WORKER` switches `worker/void.config.ts` to it.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { execa } from 'execa';

const cloud = path.join(import.meta.dirname, '..');
const worker = path.join(cloud, 'worker');
// The account in `worker/void.lock.json`
const url = 'https://doglog-cloud-dev.jonahsnider.workers.dev';

const convexUrl = parseEnv(readFileSync(path.join(cloud, '.env.local'), 'utf8'))['VITE_CONVEX_URL'];
if (convexUrl === undefined || new URL(convexUrl).hostname === '127.0.0.1') {
	console.error('cloud/.env.local must use a cloud dev deployment, since the Worker and Convex call each other.');
	process.exit(1);
}

const convex = execa({ cwd: cloud, preferLocal: true, stderr: 'inherit' });
let { stdout: secret } = await convex('convex', ['env', 'get', 'DASHBOARD_SYNC_SECRET'], { reject: false });
if (secret === '') {
	secret = randomBytes(32).toString('base64url');
	await convex('convex', ['env', 'set', 'DASHBOARD_SYNC_SECRET', secret]);
}

// Secret commands read the platform from here, which only `void deploy` writes otherwise
mkdirSync(path.join(worker, '.void'), { recursive: true });
const project = path.join(worker, '.void', 'project.json');
if (!existsSync(project)) {
	writeFileSync(project, `${JSON.stringify({ platform: 'cloudflare' }, null, 2)}\n`);
}

const lock = path.join(worker, 'void.lock.json');
const devLock = path.join(worker, 'void.dev.lock.json');
const prodLock = readFileSync(lock, 'utf8');
const voidCli = execa({
	cwd: worker,
	preferLocal: true,
	env: { DOGLOG_DEV_WORKER: '1', VITE_CONVEX_URL: convexUrl, CLOUDFLARE_WORKERS_SUBDOMAIN: 'jonahsnider' },
});
// Void stops on Ctrl+C itself, so the lock files are still put back
process.on('SIGINT', () => {});
rmSync(lock);
if (existsSync(devLock)) {
	renameSync(devLock, lock);
}
try {
	await voidCli('void', ['secret', 'put', 'DASHBOARD_SYNC_SECRET'], { input: secret, stderr: 'inherit' });
	// A staged deploy right after a secret changes fails its readiness check, and a dev Worker can take traffic first
	await voidCli('void', ['deploy', '--platform', 'cloudflare', '--atomic'], { stdio: 'inherit' });
} finally {
	if (existsSync(lock)) {
		renameSync(lock, devLock);
	}
	writeFileSync(lock, prodLock);
}

await convex('convex', ['env', 'set', 'DASHBOARD_SYNC_URL', url]);
console.log(`${convexUrl} uses the dashboard sync Worker at ${url}`);

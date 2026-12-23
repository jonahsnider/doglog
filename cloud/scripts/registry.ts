import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { boolean, command, positional, run } from '@drizzle-team/brocli';
import { execa } from 'execa';
import { unpackExtension } from '../../studio/src/extensions/manifest.ts';

for (const path of ['.env.local', '.env']) {
	if (existsSync(path)) process.loadEnvFile(path);
}

async function invoke(name: string, prod: boolean, args: object = {}) {
	// A deployment key overrides the CLI's deployment selector.
	const key = process.env['CONVEX_DEPLOY_KEY'] || process.env['CONVEX_DEPLOYMENT_TOKEN'];
	const deployment = process.env['CONVEX_DEPLOYMENT'];
	if (!prod && !key && deployment && !/^(dev|local|anonymous):/u.test(deployment)) {
		throw new Error('Select a development deployment or pass --prod for production.');
	}
	if (key && (prod ? key.startsWith('dev:') : !key.startsWith('dev:'))) {
		throw new Error('The deployment key must match the --prod setting.');
	}
	const { stdout } = await execa(
		'convex',
		['run', ...(prod ? ['--prod'] : []), `registry:${name}`, JSON.stringify(args)],
		{ preferLocal: true },
	);
	return JSON.parse(stdout);
}

async function print(name: string, prod: boolean, args?: object) {
	const result = await invoke(name, prod, args);
	if (result.error) throw new Error(result.error);
	console.log(JSON.stringify(result));
}

const prod = boolean().default(false);
const id = positional().required();
const publish = command({
	name: 'publish',
	options: { file: positional().required(), prod, force: boolean().default(false) },
	async handler({ file, prod, force }) {
		const bytes = await readFile(file);
		if (bytes.length > 50 * 1024 * 1024) throw new Error('Managed extensions must be 50 MiB or smaller.');
		const {
			manifest: { id, name, version, studioVersion },
		} = unpackExtension(bytes);
		const hash = createHash('sha256').update(bytes).digest('base64');
		const url = await invoke('upload', prod);
		const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: bytes });
		if (!response.ok) throw new Error(`Upload failed (HTTP ${response.status}).`);
		const { storageId } = await response.json();
		await print('publish', prod, { id, name, version, studioVersion, hash, storageId, force });
	},
});

await run(
	[
		publish,
		command({ name: 'list', options: { prod }, handler: ({ prod }) => print('list', prod) }),
		command({ name: 'info', options: { id, prod }, handler: ({ id, prod }) => print('info', prod, { id }) }),
		...['grant', 'revoke'].map((name) =>
			command({
				name,
				options: { id, teamId: positional().required(), prod },
				handler: ({ id, teamId, prod }) => print('enroll', prod, { id, teamId, grant: name === 'grant' }),
			}),
		),
		command({
			name: 'delete',
			options: { id, prod, yes: boolean() },
			handler: ({ id, prod, yes }) => {
				if (!yes) throw new Error('Pass --yes to delete the package and all grants.');
				return print('remove', prod, { id });
			},
		}),
	],
	{ name: 'registry' },
);

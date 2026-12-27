import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build, loadEnv } from 'vite';

const url = loadEnv('production', process.cwd())['VITE_CONVEX_URL'];
if (url === undefined || !URL.canParse(url)) {
	throw new Error('Set VITE_CONVEX_URL to the Cloud deployment URL before building Systemcore.');
}

const outDir = 'build/systemcore';
await build({
	configFile: false,
	publicDir: false,
	resolve: {
		alias: [
			{ find: '@', replacement: resolve('src') },
			{ find: /^loro-crdt$/u, replacement: 'loro-crdt/base64' },
		],
	},
	build: {
		outDir,
		target: 'node26',
		ssr: 'systemcore/main.ts',
		rolldownOptions: {
			external: ['cpu-features'],
			output: { format: 'cjs', entryFileNames: 'main.cjs', codeSplitting: false },
		},
	},
	ssr: { noExternal: true },
});
// Cross-builds use the matching Linux ARM64 runtime. Native builds use the running executable.
const executable = process.env['SYSTEMCORE_NODE'];
const config = `${outDir}/sea.json`;
const output = `${outDir}/studio`;
writeFileSync(
	config,
	JSON.stringify({ executable, main: `${outDir}/main.cjs`, output, disableExperimentalSEAWarning: true }),
);
execFileSync(process.execPath, ['--build-sea', config], { stdio: 'inherit' });
if (process.platform === 'darwin' && executable === undefined) {
	execFileSync('codesign', ['--force', '--sign', '-', output], { stdio: 'inherit' });
}

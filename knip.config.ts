import type { KnipConfig } from 'knip';

const config: KnipConfig = {
	// Only DogLog Studio is set up for Knip so far
	ignoreWorkspaces: ['lib', 'docs'],
	ignoreBinaries: [
		// `pnpm build` in CI workflows runs in the docs workspace
		'build',
		// Run from the studio workspace with `pnpm --dir studio exec`
		'wrangler',
		// Run from the cloud workspace with `pnpm --dir cloud exec` by the Convex MCP server in `.mcp.json`
		'convex',
		// Runs the field model's Python project in CI, see `studio/scripts/field3d`
		'uv',
		// Installed separately to generate the native iOS project
		'xcodegen',
	],
	compilers: {
		// Finds packages Studio imports from CSS, like its fonts
		css: (text: string) => [...text.matchAll(/(?<=@)import[^;]+/g)].join('\n'),
	},
	workspaces: {
		'.': {
			// An optional peer of Vite+'s Oxfmt, which formats `.astro` files with it, see `astro` in `vite.config.ts`
			ignoreDependencies: ['@astrojs/compiler-rs'],
		},
		'packages/doglog-studio-embed': {
			// `vp pack` loads it to generate types with `dts.generator: 'tsgo'`
			ignoreDependencies: ['@typescript/native-preview'],
		},
		'packages/widget-sdk': {
			// The standalone Vite example has its own dependencies outside the workspace.
			ignore: ['examples/drive/**'],
			ignoreDependencies: ['@typescript/native-preview'],
		},
		'packages/dashboards': {
			// Vite+ type checks it, so it has no `typescript` dependency to turn on Knip's TypeScript plugin
			typescript: { config: ['tsconfig.json'] },
		},
		'packages/log-formula': {
			// `vp pack` loads it to generate types with `dts.generator: 'tsgo'`
			ignoreDependencies: ['@typescript/native-preview'],
		},
		'cloud/worker': {
			// Void loads routes, middleware, and Durable Objects by their file paths
			entry: ['routes/**/*.ts', 'middleware/*.ts', 'durable-objects/*.ts', 'env.ts', 'void.config.ts'],
			// Loading the Vite config runs Void's plugin, which writes project files relative to the working directory
			vite: false,
		},
		studio: {
			// Installed separately by assets/og-video/package.json.
			ignoreDependencies: ['remotion'],
			entry: [
				// Invoked by ios/build-renderer.sh
				'ios/sample.mjs',
				// Knip has no React Doctor plugin
				'doctor.config.ts',
				// scripts/build-systemcore.ts bundles the service by path.
				'systemcore/main.ts',
				// The standalone renderer loads the link preview composition by path.
				'assets/og-video/index.tsx',
				// The build prerenders it into `index.html` by its path, see `appShellPlugin()` in `vite.config.ts`
				'src/app-shell.tsx',
			],
		},
	},
};

export default config;

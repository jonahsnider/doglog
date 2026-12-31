// Builds the widgets that extensions show inside their own frames, see `src/extensions/renderer`. A frame can't load
// Studio's files itself, so Studio sends them as data and `loader.js` makes a module from each one.
import { astryxStylex } from '@astryxdesign/build/vite';
import react from '@vitejs/plugin-react';
import { existsSync } from 'node:fs';
import path from 'node:path';
import svgr from 'vite-plugin-svgr';
import { defineConfig, type Plugin } from 'vite-plus';
import { type RendererChunk, type RendererManifest, rendererProtocol } from './src/extensions/renderer/manifest.ts';
import packageJson from './package.json' with { type: 'json' };

const entry = path.join(import.meta.dirname, 'src/extensions/renderer/app/index.tsx');
const appDist = path.join(import.meta.dirname, 'dist');
/** The dev server builds the widgets without the app, so they don't share its files */
const standalone = process.env['DOGLOG_WIDGETS_OUT'] !== undefined;
const outDir = process.env['DOGLOG_WIDGETS_OUT'] ?? 'dist/widgets';
const inPackage = /[\\/]node_modules[\\/]|^\0/u;

const stubs: Readonly<Record<string, string>> = {
	// Dashboards are saved in Loro documents, which widgets in a frame don't have, so its WASM isn't sent
	'loro-crdt': `class Unavailable { constructor() { throw new Error("Dashboards aren't available in an extension's frame"); } }
export { Unavailable as LoroDoc, Unavailable as LoroMap, Unavailable as UndoManager };
export const decodeImportBlobMeta = () => new Unavailable();`,
	// Frames have an opaque origin, which can't use IndexedDB. Nothing is saved, so everything is missing.
	'idb-keyval': `const nothing = async () => undefined, none = async () => [];
export const createStore = () => nothing;
export { nothing as get, nothing as set, nothing as setMany, nothing as del, nothing as delMany, nothing as update, nothing as clear, none as keys, none as entries, none as values, none as getMany };`,
};

/** Replaces packages that need what a frame doesn't have */
function stubPackages(): Plugin {
	return {
		name: 'doglog-stub-packages',
		enforce: 'pre',
		resolveId: (id) => (id in stubs ? `\0stub:${id}` : undefined),
		load: (id) => (id.startsWith('\0stub:') ? stubs[id.slice(6)] : undefined),
	};
}

/** Splits rules that only work in the document out of the stylesheet, which each widget's shadow root uses */
function splitStyles(css: string) {
	const properties = css.match(/@property [^{]+\{[^}]*\}/gu) ?? [];
	const fonts: RendererManifest['fonts'][number][] = [];
	for (const [rule] of css.matchAll(/@font-face\{[^}]*\}/gu)) {
		const file = /url\([^)]*\/([^/)]+\.woff2)\)/u.exec(rule)?.[1];
		const family = /font-family:"?([^;"]+)/u.exec(rule)?.[1];
		const weight = /font-weight:([^;}]+)/u.exec(rule)?.[1];
		// Other alphabets use the system's fonts, a frame would have to load every font up front to have them
		if (file !== undefined && family !== undefined && weight !== undefined && /-latin-(?!ext).*-normal/u.test(file)) {
			fonts.push({ file: `assets/${file}`, family, weight });
		}
	}
	const scoped = css
		.replaceAll(/@property [^{]+\{[^}]*\}|@font-face\{[^}]*\}/gu, '')
		.replaceAll(/:root(?::root)?((?:\.[\w-]+)?)/gu, (_, state: string) => (state === '' ? ':host' : `:host(${state})`));
	return { scoped, properties: properties.join(''), fonts };
}

/**
 * Makes chunks loadable as data. Imports name their chunk instead of a path, dynamic ones go through the frame's loader,
 * and the manifest lists what each chunk needs.
 */
function manifestPlugin(): Plugin {
	return {
		name: 'doglog-widgets-manifest',
		apply: 'build',
		enforce: 'post',
		generateBundle: {
			order: 'post',
			handler(_options, bundle) {
				const outputs = Object.values(bundle);
				const chunks = outputs.filter((output) => output.type === 'chunk');
				const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
				// A chunk is shared unless it, or anything it can load, has Studio's own code
				const own = new Set(
					chunks.filter(({ moduleIds }) => moduleIds.some((id) => !inPackage.test(id))).map(({ fileName }) => fileName),
				);
				for (let size = -1; size !== own.size;) {
					size = own.size;
					for (const { fileName, imports, dynamicImports } of chunks) {
						if ([...imports, ...dynamicImports].some((name) => own.has(name))) {
							own.add(fileName);
						}
					}
				}
				const visit = (name: string, parents: readonly string[]) => {
					if (parents.includes(name)) {
						this.error(
							`Chunks import each other, so they can't be loaded one by one: ${[...parents, name].join(', ')}`,
						);
					}
					for (const next of byName.get(name)?.imports ?? []) {
						visit(next, [...parents, name]);
					}
				};
				const listed: Record<string, RendererChunk> = {};
				let main: string | undefined;
				for (const chunk of chunks) {
					const { fileName, imports, dynamicImports } = chunk;
					if (chunk.isEntry) {
						main = fileName;
						visit(fileName, []);
					}
					for (const name of dynamicImports) {
						visit(name, []);
						const file = path.basename(name).replaceAll('.', '\\.');
						chunk.code = chunk.code.replaceAll(
							new RegExp(`import\\(\\s*(["'\`])\\./${file}\\1\\s*\\)`, 'gu'),
							`__doglog.load(${JSON.stringify(name)})`,
						);
					}
					for (const name of imports) {
						const file = path.basename(name).replaceAll('.', '\\.');
						chunk.code = chunk.code.replaceAll(new RegExp(`(["'\`])\\./${file}\\1`, 'gu'), `"doglog-chunk:${name}"`);
					}
					const missed = /(?<![.\w$])import\(.{0,60}|(?:from|import)\s*["'`]\.\/.{0,60}/su.exec(chunk.code)?.[0];
					if (missed !== undefined) {
						this.error(`${fileName} has an import the frame can't load: ${missed}`);
					}
					listed[fileName] = { imports, shared: !own.has(fileName) };
				}
				const style = outputs.find((output) => output.type === 'asset' && output.fileName.endsWith('.css'));
				if (style?.type !== 'asset' || main === undefined) {
					this.error('The widgets are missing their entry or stylesheet');
				}
				const { scoped, properties, fonts } = splitStyles(String(style.source));
				// `index.css` declares the order of the layers for the app
				style.source = `@layer reset,astryx-base,astryx-theme,product;${scoped}`;
				const files: Record<string, RendererManifest['files'][string]> = {};
				for (const { type, fileName } of outputs) {
					if (/\.woff2?$/u.test(fileName) && !fonts.some(({ file }) => file === fileName)) {
						delete bundle[fileName];
						continue;
					}
					if (standalone || type === 'chunk') {
						files[fileName] = 'widgets';
					} else if (existsSync(path.join(appDist, fileName))) {
						files[fileName] = 'app';
					} else {
						// The desktop app leaves past seasons' fields out, see `noPastSeasonsPlugin` in `vite.config.ts`
						files[fileName] =
							process.env['TAURI_ENV_PLATFORM'] !== undefined && /\/field-\d{4}-/u.test(fileName)
								? 'website'
								: 'widgets';
					}
					if (files[fileName] !== 'widgets') {
						delete bundle[fileName];
					}
				}
				const manifest: RendererManifest = {
					protocol: rendererProtocol,
					entry: main,
					css: style.fileName,
					properties,
					fonts,
					chunks: listed,
					files,
				};
				this.emitFile({ type: 'asset', fileName: 'manifest.json', source: JSON.stringify(manifest) });
			},
		},
	};
}

export default defineConfig({
	publicDir: false,
	plugins: [
		stubPackages(),
		...astryxStylex({ stylexOverrides: { lightningcssOptions: { minify: true } } }),
		react({ compiler: true, include: /\/src\/.*\.[jt]sx?$/u, exclude: [/\/node_modules\//u] }),
		svgr(),
		manifestPlugin(),
	],
	define: {
		STUDIO_VERSION: JSON.stringify(packageJson.version),
		STUDIO_NATIVE_COMMIT: 'null',
		STUDIO_SYSTEMCORE: false,
		STUDIO_NATIVE: false,
		STUDIO_DESKTOP: false,
		STUDIO_EMBED: true,
		'import.meta.env.VITE_DOGLOG_WIDGETS': '"1"',
	},
	resolve: { tsconfigPaths: true },
	experimental: {
		renderBuiltUrl: (filename, { hostType }) =>
			hostType === 'js' ? { runtime: `__doglog.asset(${JSON.stringify(filename)})` } : { relative: true },
	},
	build: {
		outDir,
		emptyOutDir: true,
		// The frame loads the one stylesheet itself
		cssCodeSplit: false,
		modulePreload: false,
		assetsInlineLimit: 0,
		rolldownOptions: {
			input: { widgets: entry },
			preserveEntrySignatures: 'strict',
			output: {
				// Dependencies apart from Studio's own code, which each scope runs again, see `loader.js`
				codeSplitting: {
					groups: [
						{ name: 'vendor', test: inPackage, entriesAware: true },
						{ name: 'studio', test: /[\\/]src[\\/]/u, entriesAware: true },
					],
				},
			},
		},
	},
	// `loader.js` runs them as scripts, not modules
	worker: { format: 'iife' },
});

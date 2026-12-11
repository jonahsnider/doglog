import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * What a cold start downloads: the entry script and the chunks its page preloads. Rolldown names and splits them, so
 * they're read from the built page.
 * @param {string} dir The build's folder
 * @returns {string[]}
 */
function startupFiles(dir) {
	const html = readFileSync(path.join(import.meta.dirname, dir, 'index.html'), 'utf8');
	const scripts = html.matchAll(/<(?:script[^>]* src|link[^>]* rel="modulepreload"[^>]* href)="([^"]+\.js)"/gu);
	return [...scripts].map(([, url]) => path.join(dir, 'assets', path.basename(url)));
}

export default [
	{
		name: 'Startup chunks',
		path: startupFiles('dist'),
	},
	{
		name: 'Embed startup chunks',
		path: startupFiles('dist/embed'),
	},
	{
		name: 'Loro WASM',
		path: 'dist/assets/loro_wasm_bg-*.wasm',
	},
	{
		name: 'Draco assets',
		path: ['dist/assets/draco_decoder-*.{js,wasm}', 'dist/assets/draco_wasm_wrapper-*.js'],
	},
];

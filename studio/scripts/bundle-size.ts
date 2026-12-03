import filePlugin from '@size-limit/file';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import sizeLimit from 'size-limit';

const metrics = ['Startup JS', 'Loro WASM', 'Offline precache'];

async function measure(dir: string): Promise<number[]> {
	const [html, sw] = await Promise.all([
		readFile(resolve(dir, 'index.html'), 'utf8'),
		readFile(resolve(dir, 'sw.js'), 'utf8'),
	]);
	// Count the HTML-declared startup requests, not lazy chunks discovered at runtime.
	const startupFiles = [...html.matchAll(/<(?:link|script)\b[^>]+>/gu)].flatMap(([tag]) => {
		if (!/\b(?:type="?module"?|rel="?(?:modulepreload|preload)"?)(?:\s|>)/u.test(tag)) {
			return [];
		}
		const path = /\b(?:href|src)="?(\/assets\/[^"\s>]+)/u.exec(tag)?.[1];
		return path === undefined ? [] : [path.slice(1)];
	});
	// Use the generated Workbox list so the offline total includes lazy assets, but excludes files Workbox ignores.
	const precache = /\.precacheAndRoute\(\[(.*?)\]/su.exec(sw)?.[1] ?? '';
	const filesByMetric = [
		startupFiles.filter((file) => file.endsWith('.js')),
		startupFiles.filter((file) => /\/loro_wasm_bg-.*\.wasm$/u.test(file)),
		[...precache.matchAll(/\burl:"([^"]+)"/gu)].map((match) => match[1]!),
	];
	return Promise.all(
		filesByMetric.map(async (files, index) => {
			if (files.length === 0) {
				throw new Error(`No files found for ${metrics[index]} in ${dir}`);
			}
			const results = await sizeLimit(
				[filePlugin],
				[...new Set(files)].map((file) => resolve(dir, file)),
			);
			const result: unknown = Array.isArray(results) ? results[0] : undefined;
			if (typeof result !== 'object' || result === null || !('size' in result) || typeof result.size !== 'number') {
				throw new Error(`Size Limit returned no size for ${metrics[index]}`);
			}
			return result.size;
		}),
	);
}

const [, , headDir = 'dist', baseDir] = process.argv;
const head = await measure(headDir);
const base = baseDir === undefined ? undefined : await measure(baseDir);
const size = new Intl.NumberFormat('en-US');
const delta = new Intl.NumberFormat('en-US', { signDisplay: 'exceptZero' });

console.log('## Studio bundle sizes (Brotli bytes)\n');
console.log(
	base ? '| Metric | Base | PR | Change |\n| --- | ---: | ---: | ---: |' : '| Metric | Size |\n| --- | ---: |',
);
for (const [index, metric] of metrics.entries()) {
	console.log(
		base
			? `| ${metric} | ${size.format(base[index]!)} | ${size.format(head[index]!)} | ${delta.format(head[index]! - base[index]!)} |`
			: `| ${metric} | ${size.format(head[index]!)} |`,
	);
}

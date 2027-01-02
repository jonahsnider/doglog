import { strToU8, zipSync } from 'fflate';
import { expect, test } from 'vite-plus/test';
import { compatibilityError, developmentUrl, manifestSchema, unpackExtension } from './manifest';

const widget = { id: 'wheel', name: 'Wheel', entry: './views/wheel.html' };
const metadata = {
	id: 'org.team581.drive',
	name: 'Drive',
	version: '1.0.0',
	studioVersion: '2026.7.0',
};
const manifest = { ...metadata, widgets: [widget] };
const parser = {
	id: 'drive',
	name: 'Drive telemetry',
	extensions: ['.csv', '.data.gz'],
	entrypoint: './parsers/drive.js',
};
const site = { 'manifest.json': strToU8(JSON.stringify(manifest)), 'views/wheel.html': strToU8('<main>Wheel</main>') };

test('an archive resolves widget pages against the package root and rejects ambiguous paths', () => {
	expect(unpackExtension(zipSync(site)).manifest).toEqual(manifest);
	expect(() => unpackExtension(zipSync({ 'manifest.json': site['manifest.json'] }))).toThrow('missing');
	for (const path of ['../outside', '/absolute', 'a/../index', 'a\\b', '%2e%2e/escape', 'a//b']) {
		expect(() => unpackExtension(zipSync({ ...site, [path]: new Uint8Array() }))).toThrow('Invalid or duplicate');
	}
});
test('parser-only and mixed archives require every referenced bundle', () => {
	for (const base of [metadata, manifest]) {
		const input = { ...base, logParsers: [parser] };
		const files = { ...site, 'manifest.json': strToU8(JSON.stringify(input)) };
		expect(() => unpackExtension(zipSync(files))).toThrow('missing "./parsers/drive.js"');
		const archive = zipSync({ ...files, 'parsers/drive.js': strToU8('export default {}') });
		expect(unpackExtension(archive).manifest).toEqual({ widgets: [], ...input });
	}
});
test('manifests require contributions with unique IDs', () => {
	for (const input of [
		metadata,
		{ ...metadata, widgets: [], logParsers: [] },
		{ ...metadata, logParsers: [parser, parser] },
		{ ...manifest, logParsers: [{ ...parser, id: widget.id }] },
	]) {
		expect(manifestSchema.safeParse(input).success).toBe(false);
	}
});
test('parsers require dotted suffixes and relative JavaScript paths', () => {
	for (const invalid of [
		{ extensions: [] },
		{ extensions: ['.csv', 'txt'] },
		{ extensions: ['.'] },
		{ extensions: ['.csv/path'] },
		{ entrypoint: '../drive.js' },
		{ entrypoint: '/drive.js' },
		{ entrypoint: 'https://example.org/drive.js' },
		{ entrypoint: 'drive.html' },
		{ trusted: true },
	]) {
		expect(manifestSchema.safeParse({ ...manifest, logParsers: [{ ...parser, ...invalid }] }).success).toBe(false);
	}
});
test('manifests reject duplicate widgets, invalid options and unpinned targets', () => {
	expect(manifestSchema.safeParse({ ...manifest, widgets: [widget, widget] }).success).toBe(false);
	expect(manifestSchema.safeParse({ ...manifest, studioVersion: '^2026.7.0' }).success).toBe(false);
	const limit = { type: 'number', name: 'Limit', min: 1, max: 5, default: 6 };
	expect(manifestSchema.safeParse({ ...manifest, widgets: [{ ...widget, options: { limit } }] }).success).toBe(false);
});
test('compatibility spans seasons and exempts desktop previews', () => {
	expect(compatibilityError('2026.7.0', '2027.1.0', false)).toBeUndefined();
	expect(compatibilityError('2026.5.0', '2027.1.0', false)).toContain('extension');
	expect(compatibilityError('2027.1.0', '2026.7.0', false)).toContain('Update Studio');
	expect(compatibilityError('2026.7.0', '2026.7.0-dev.1', true)).toBeUndefined();
	expect(compatibilityError('2026.7.0', '2026.7.0-dev.1', false)).toContain('Update Studio');
	expect(compatibilityError('2027.1.0', '2026.7.0', true)).toContain('Update Studio');
});
test('only HTTPS and loopback servers can supply development manifests', () => {
	for (const url of ['http://localhost:5174', 'http://[::1]', 'https://example.org']) {
		expect(developmentUrl(url).origin).toBe(url);
	}
	for (const url of ['http://localhost.example.org', 'file:///test', 'https://user@example.org']) {
		expect(() => developmentUrl(url)).toThrow('HTTPS');
	}
});

test('a background-only extension must include its worker bundle', () => {
	const background = { entrypoint: './worker.js' };
	const files = { 'manifest.json': strToU8(JSON.stringify({ ...metadata, background })) };
	expect(() => unpackExtension(zipSync(files))).toThrow('missing "./worker.js"');
	expect(unpackExtension(zipSync({ ...files, 'worker.js': strToU8('export default {}') })).manifest.background).toEqual(
		background,
	);
	expect(manifestSchema.safeParse({ ...metadata, background: { entrypoint: '../escape.js' } }).success).toBe(false);
});
test('pages show a widget from the same extension, and a page-only widget has a page', () => {
	const page = { id: 'review', name: 'Drive review', icon: 'chart-no-axes-combined', widget: 'wheel' };
	const hidden = { ...widget, pageOnly: true };
	expect(manifestSchema.parse({ ...manifest, widgets: [hidden], pages: [page] }).pages).toEqual([page]);
	for (const invalid of [
		{ pages: [{ ...page, widget: 'other' }] },
		{ pages: [{ ...page, id: 'wheel' }] },
		{ pages: [{ ...page, icon: './icon.svg' }] },
		{ widgets: [hidden] },
	]) {
		expect(manifestSchema.safeParse({ ...manifest, ...invalid }).success).toBe(false);
	}
});
test('commands declare which resources they handle, and intents or public access can replace a context', () => {
	const command = { id: 'compare', name: 'Compare', entrypoint: 'compare.js', contexts: [] };
	const parse = (rest: object) =>
		manifestSchema.safeParse({ ...metadata, commands: [{ ...command, ...rest }] }).success;
	const intent = { intent: 'visualize', resource: 'entry', types: ['struct:Pose2d'], name: '/Drive/*' };
	expect(parse({})).toBe(false);
	expect(parse({ public: false })).toBe(false);
	expect(parse({ public: true })).toBe(true);
	expect(parse({ intents: [intent, { intent: 'org.team581.drive/compare', resource: 'source' }] })).toBe(true);
	for (const invalid of [
		{ ...intent, intent: 'compare' },
		{ ...intent, resource: 'source' },
		{ ...intent, resource: 'widget' },
		{ ...intent, types: [] },
	]) {
		expect(parse({ intents: [invalid] })).toBe(false);
	}
});

test('a field is enough for an extension, and its files have to be in the package', () => {
	const field = { id: '2019', name: '2019 Deep Space', length: 16.46, width: 8.23, model: 'fields/2019.glb' };
	const files = { 'manifest.json': strToU8(JSON.stringify({ ...metadata, fields: [field] })) };
	expect(() => unpackExtension(zipSync(files))).toThrow('missing "fields/2019.glb"');
	const archive = zipSync({ ...files, 'fields/2019.glb': new Uint8Array() });
	expect(unpackExtension(archive).manifest.fields).toEqual([field]);
	for (const invalid of [{ width: 0 }, { model: '../2019.glb' }, { image: '2019.html' }, { driverStations: [1, 2] }]) {
		expect(manifestSchema.safeParse({ ...metadata, fields: [{ ...field, ...invalid }] }).success).toBe(false);
	}
});

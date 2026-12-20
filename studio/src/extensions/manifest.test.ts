import { strToU8, zipSync } from 'fflate';
import { expect, test } from 'vite-plus/test';
import { compatibilityError, developmentUrl, manifestSchema, unpackExtension } from './manifest';

const widget = { id: 'wheel', name: 'Wheel', entry: './views/wheel.html' };
const manifest = {
	id: 'org.team581.drive',
	name: 'Drive',
	version: '1.0.0',
	studioVersion: '2026.7.0',
	widgets: [widget],
};
const site = { 'manifest.json': strToU8(JSON.stringify(manifest)), 'views/wheel.html': strToU8('<main>Wheel</main>') };

test('an archive resolves widget pages against the package root and rejects ambiguous paths', () => {
	expect(unpackExtension(zipSync(site)).manifest).toEqual(manifest);
	expect(() => unpackExtension(zipSync({ 'manifest.json': site['manifest.json'] }))).toThrow('missing');
	for (const path of ['../outside', '/absolute', 'a/../index', 'a\\b', '%2e%2e/escape', 'a//b']) {
		expect(() => unpackExtension(zipSync({ ...site, [path]: new Uint8Array() }))).toThrow('Invalid or duplicate');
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
	expect(compatibilityError('2027.1.0', '0.1.1', true)).toBeUndefined();
});
test('only HTTPS and loopback servers can supply development manifests', () => {
	for (const url of ['http://localhost:5174', 'http://[::1]', 'https://example.org']) {
		expect(developmentUrl(url).origin).toBe(url);
	}
	for (const url of ['http://localhost.example.org', 'file:///test', 'https://user@example.org']) {
		expect(() => developmentUrl(url)).toThrow('HTTPS');
	}
});

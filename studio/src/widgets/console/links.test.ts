import { expect, test } from 'vite-plus/test';
import { consoleLinks } from './links';

test('keeps URL offsets and balanced delimiters inside prose', () => {
	const text = 'See (https://example.org/a(b)).\n  HTTP://[::1]:5800/status?q=x#y!';
	const links = consoleLinks(text, 'web');
	expect(links.map(({ start, end }) => text.slice(start, end))).toEqual([
		'https://example.org/a(b)',
		'HTTP://[::1]:5800/status?q=x#y',
	]);
});

test('only links local files for the current desktop platform', () => {
	const text = 'file:///tmp/a%20b file:///C:/Logs/a%23b';
	expect(consoleLinks(text, 'web')).toEqual([]);
	expect(consoleLinks(text, 'unix').map((link) => link.path)).toEqual(['/tmp/a b']);
	expect(consoleLinks(text, 'windows').map((link) => link.path)).toEqual(['C:/Logs/a#b']);
});

test('rejects remote paths, malformed links, credentials and other protocols', () => {
	const text = [
		'file://server/share',
		'file:////server/share',
		'file:///%2Fserver/share',
		'file:///%5C%5Cserver/share',
		'file:///tmp/%ff',
		'file:///C:/a%00b',
		'https://[invalid',
		'https://user@example.org',
		'vscode://file/a',
		'javascript:alert(1)',
	].join(' ');
	expect(consoleLinks(text, 'unix')).toEqual([]);
	expect(consoleLinks(text, 'windows')).toEqual([]);
});

test('keeps apostrophes in paths and skips surrounding quotes', () => {
	expect(consoleLinks("Saved 'file:///tmp/O'Brien.log'.", 'unix')[0]?.path).toBe("/tmp/O'Brien.log");
});

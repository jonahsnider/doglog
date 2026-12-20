/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, test } from 'vite-plus/test';

const script = readFileSync(new URL('./windows-ipc.js.in', import.meta.url), 'utf8').replace(
	'__INVOKE_KEY__',
	'"test-key"',
);

function initialize(mainFrame: boolean) {
	const internals = {};
	const window = { __TAURI_INTERNALS__: internals };
	Object.assign(window, { top: mainFrame ? window : {} });
	runInNewContext(script, { window });
	return internals;
}

test('only the top frame gets the authenticated IPC transport', () => {
	expect(initialize(false)).not.toHaveProperty('postMessage');
	expect(initialize(true)).toHaveProperty('postMessage');
});

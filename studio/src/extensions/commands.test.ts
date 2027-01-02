import { expect, test, vi } from 'vite-plus/test';
import { zipSync, strToU8 } from 'fflate';
import { unpackExtension } from './manifest';
import { DataSet } from '@/data/data-set';
import { AliasEntry } from '@/data/alias-entry';
import { createRun } from './processor-run';
import { commandSamples, extensionCommands, runExtensionCommand } from './commands';
import { assignShortcuts, hasShortcuts } from './use-palette-commands';
import type { Extension } from './manager';

// oxlint-disable-next-line landmines/no-test-doubles -- No page address in the Node test environment.
vi.stubGlobal('location', { origin: 'https://studio.test', pathname: '/' });
await Promise.all([
	import('./dashboard'),
	import('./open-page'),
	import('./bridge'),
	import('./parser-sandbox'),
	import('./command-requests'),
	import('./resource-links'),
]);

const command = { id: 'inspect', name: 'Inspect', entrypoint: 'inspect.js', shortcut: 'Alt+Shift+I' };
const manifest = {
	id: 'analysis',
	name: 'Analysis',
	version: '1.0.0',
	studioVersion: '2026.7.0',
	commands: [command, { ...command, id: 'second' }, { ...command, id: 'agent', contexts: [], mcp: true }],
};
const files = { 'manifest.json': strToU8(JSON.stringify(manifest)) };
const extension: Extension = {
	key: 'analysis',
	active: true,
	source: 'local',
	baseUrl: '',
	manifest: unpackExtension(zipSync({ ...files, 'inspect.js': strToU8('export default {}') })).manifest,
};

test('command-only packages require a bundled handler and MCP access is opt-in', async () => {
	expect(() => unpackExtension(zipSync(files))).toThrow('missing');
	expect(extensionCommands([extension], 'mcp').map((item) => item.id)).toEqual(['analysis/agent']);
	expect(extensionCommands([extension], 'widget')).toEqual([]);
	expect(extensionCommands([{ ...extension, active: false }], 'mcp')).toEqual([]);
	await expect(runExtensionCommand('analysis/inspect')).rejects.toThrow('unavailable');
});

test('registered shortcuts and saved choices take precedence over suggested keys', () => {
	const items = extensionCommands([extension], 'palette');
	const key = command.shortcut;
	expect(assignShortcuts(items, {}, new Set()).map((item) => item.shortcut)).toEqual([key, undefined]);
	expect(assignShortcuts(items, { 'analysis/second': key }, new Set()).map((item) => item.shortcut)).toEqual([
		undefined,
		key,
	]);
	expect(assignShortcuts(items, {}, new Set([key])).map((item) => item.shortcut)).toEqual([undefined, undefined]);
	expect(assignShortcuts(items, { 'analysis/inspect': null }, new Set()).map((item) => item.shortcut)).toEqual([
		undefined,
		key,
	]);
});

test('shortcuts are only handled while an extension command suggests or was assigned one', () => {
	const [suggested] = extension.manifest.commands!;
	const quiet = {
		...extension,
		manifest: { ...extension.manifest, commands: [{ ...suggested!, shortcut: undefined }] },
	};
	expect(hasShortcuts([], { 'analysis/inspect': 'Alt+X' })).toBe(false);
	expect(hasShortcuts([quiet], {})).toBe(false);
	expect(hasShortcuts([quiet], { 'analysis/inspect': 'Alt+X' })).toBe(true);
	expect(hasShortcuts([extension], {})).toBe(true);
	expect(hasShortcuts([{ ...extension, active: false }], {})).toBe(false);
	expect(hasShortcuts([extension], { 'analysis/inspect': null, 'analysis/second': null })).toBe(false);
});

test('one-shot command reads wait for cold processor chains, aliases and all input batches', async () => {
	const data = new DataSet(() => {});
	const raw = data.addEntry('/raw', 'double');
	for (let i = 0; i < 1025; i++) {
		data.addSample(raw, i * 1e6, i);
	}
	function double(name: string, input: typeof raw) {
		return createRun(data, { ...command, inputs: [input.name], outputs: { [name]: 'double' } }, [input], {
			start: () =>
				Promise.resolve((samples) =>
					Promise.resolve({ kind: 'results', results: samples.map(({ value }) => ({ [name]: Number(value) * 2 })) }),
				),
			publish() {},
			error(error) {
				throw error;
			},
			reset() {},
			dispose() {},
		}).outputs[0]!;
	}
	const first = double('/first', raw);
	const second = double('/second', first);
	const alias = new AliasEntry('/alias', second);
	const signal = new AbortController().signal;
	const [aliased, direct] = await Promise.all([commandSamples(alias, 0, signal), commandSamples(first, 0, signal)]);
	expect(aliased.values).toHaveLength(1025);
	expect(aliased.values.at(-1)).toBe(4096);
	expect(aliased.timestamps.at(-1)).toBe(1024);
	expect(direct.values.at(-1)).toBe(2048);
	data.addSample(raw, 1025e6, 1025);
	expect((await commandSamples(second, 0, signal)).values.at(-1)).toBe(4100);
});

test('one-shot reads can finish while newer live input is still processing', async () => {
	const data = new DataSet(() => {});
	const raw = data.addEntry('/raw', 'double');
	data.addSample(raw, 0, 1);
	let finish!: () => void;
	const responses = [
		Promise.resolve({ kind: 'results', results: [{ '/result': 1 }] }),
		new Promise<Record<string, unknown>>((resolve) => {
			finish = () => resolve({ kind: 'results', results: [{ '/result': 2 }] });
		}),
	];
	const run = createRun(data, { ...command, inputs: [raw.name], outputs: { '/result': 'double' } }, [raw], {
		start: () => Promise.resolve(() => responses.shift()!),
		publish() {},
		error(error) {
			throw error;
		},
		reset() {},
		dispose() {},
	});
	try {
		const requested = commandSamples(run.outputs[0]!, 0, new AbortController().signal);
		data.addSample(raw, 1e6, 2);
		expect(await requested).toEqual({ timestamps: [0], values: [1] });
		expect(responses).toHaveLength(0);
	} finally {
		run.dispose();
		finish();
	}
});

const unpack = (variations: unknown) =>
	unpackExtension(
		zipSync({
			'manifest.json': strToU8(JSON.stringify({ ...manifest, commands: [{ ...command, variations }] })),
			'inspect.js': strToU8('export default {}'),
		}),
	);

test('packages must include variation providers and unambiguous static choices', () => {
	const blue = { id: 'blue', name: 'Blue' };
	expect(unpack([blue]).manifest.commands?.[0]?.variations).toEqual([blue]);
	expect(() => unpack([])).toThrow('at least one');
	expect(() => unpack([blue, blue])).toThrow('unique');
	expect(() => unpack('choices.js')).toThrow('missing');
});

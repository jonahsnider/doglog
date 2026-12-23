import { expect, test } from 'vite-plus/test';
import { readParser } from './parser-port';
import { addEmbeddedLogs } from './embedded-logs';
import { ParserOutput } from './parser-output';

function serve(names: string[], read: (index: number) => unknown) {
	const { port1, port2 } = new MessageChannel();
	port1.addEventListener('message', ({ data }: MessageEvent<{ kind: string; index: number }>) => {
		if (data.kind === 'parse') {
			port1.postMessage({ kind: 'index', names }, []);
		} else {
			port1.postMessage(read(data.index), []);
		}
	});
	port1.start();
	return port2;
}
function serveColumns(names: string[], reads: number[]) {
	return serve(names, (index) => {
		reads.push(index);
		if (index === 2) {
			return { kind: 'unreadable', message: 'Damaged frame' };
		}
		return {
			kind: 'column',
			clock: 1,
			batch: {
				type: 'double',
				name: names[index],
				timestamps: index === 1 ? new Float64Array([45, 46]) : undefined,
				values: [index, index + 1],
			},
		};
	});
}
function serveRecording(input: File, reply: MessagePort) {
	if (input.name.endsWith('.other')) {
		reply.postMessage({ error: 'Unreadable' }, []);
		return;
	}
	const port = serve(['/X'], () => ({
		kind: 'column',
		clock: 0,
		batch: { type: 'double', name: '/X', timestamps: [0, 2], ends: new Float64Array([1, 3]), values: [1, 2] },
	}));
	reply.postMessage({ name: 'Test', port }, [port]);
}
const file = new File(['recording'], 'data.test');

test('the dashboard gets its columns before a failed deferred read and the other columns still load', async () => {
	const names = ['/Other', '/Speed', '/Broken', '/Voltage'];
	const reads: number[] = [];
	const warnings: string[] = [];
	const port = serveColumns(names, reads);
	const early: string[] = [];
	const parsed = await readParser(
		{ kind: 'parser', port, contents: file, name: 'Test' },
		(name) => name === '/Speed',
		() => {},
		(message) => {
			warnings.push(message);
		},
		(log) => {
			early.push(...log.entries.keys());
		},
	);
	expect(reads).toEqual([1, 0, 2, 3]);
	expect(early).toEqual(['/Speed']);
	expect(parsed.entries.get('/Speed')?.samples.value(1)).toBe(2);
	expect(parsed.entries.get('/Speed')?.samples.timestamps).toBe(parsed.entries.get('/Other')?.samples.timestamps);
	expect(parsed.entries.get('/Voltage')?.samples.timestamps).toBe(parsed.entries.get('/Other')?.samples.timestamps);
	expect(warnings).toEqual(['Damaged frame']);
});

test('embedded recordings align by capture offsets and keep their original bytes when another parser fails', async () => {
	const output = new ParserOutput('parent');
	const parent = output.finish();
	const bytes = new Uint8Array([1, 2, 3]);
	const captures = [
		{ end: 1, time: 4_000_000 },
		{ end: 3, time: 5_000_000 },
	];
	parent.embeddedLogs.push(
		{ name: '/Drive', format: 'csv', bytes, captures },
		{ name: '/Missing', format: 'other', bytes, captures },
	);
	const warnings: string[] = [];
	await addEmbeddedLogs(parent, ['.csv', '.other'], serveRecording, (message) => {
		warnings.push(message);
	});
	expect(Array.from(parent.entries.get('/Drive/X')!.samples.timestamps.slice(0, 2))).toEqual([3_000_000, 5_000_000]);
	expect(parent.embeddedLogs[1]?.bytes).toBe(bytes);
	expect(warnings[0]).toContain('Unreadable');
});

function parse(port: MessagePort) {
	return readParser(
		{ kind: 'parser', port, contents: file, name: 'Test' },
		() => false,
		() => {},
		() => {},
	);
}

test('chunked columns preserve their shared clock and dictionary indices', async () => {
	const times = Float64Array.from({ length: 65536 }, (_, i) => i);
	const replies = [
		{ kind: 'part', field: 'timestamps', values: times },
		{ kind: 'part', field: 'timestamps', values: new Float64Array([65536]) },
		{ kind: 'part', field: 'values', values: times },
		{ kind: 'part', field: 'values', values: new Float64Array([7]) },
		{ kind: 'column', clock: 0, batch: { name: '/X', type: 'double', timestamps: undefined } },
		{ kind: 'part', field: 'codes', values: new Uint8Array(65536) },
		{ kind: 'part', field: 'codes', values: new Uint8Array([1]) },
		{
			kind: 'column',
			clock: 0,
			batch: { name: '/Y', type: 'string', timestamps: undefined, values: { dictionary: ['a', 'b'] } },
		},
	];
	const parsed = await parse(serve(['/X', '/Y'], () => replies.shift()));
	const x = parsed.entries.get('/X')!.samples;
	const y = parsed.entries.get('/Y')!.samples;
	expect(x.timestamps).toBe(y.timestamps);
	expect(x.timestamps[65536]).toBe(65536e6);
	expect(x.value(65536)).toBe(7);
	expect(y.value(65536)).toBe('b');
});

test.each([
	{ kind: 'index', names: Array.from({ length: 65537 }, () => '/A') },
	{ kind: 'schema', name: 'TooLarge', specification: 'int x;'.repeat(6000) },
	{ kind: 'details', details: { event: 'a'.repeat(4096) } },
])('rejects an oversized $kind message in the receiving worker', async (message) => {
	const { port1, port2 } = new MessageChannel();
	const result = parse(port2);
	port1.postMessage(message, []);
	await expect(result).rejects.toThrow(/limit|index/u);
	port1.close();
});

test.each([
	{ kind: 'part', field: 'timestamps', values: new Float64Array(65537) },
	{
		kind: 'column',
		clock: 0,
		batch: { name: '/X', type: 'double', timestamps: [0], values: new Float64Array(600000).subarray(0, 1) },
	},
])('rejects oversized $kind buffers after indexing', async (message) => {
	await expect(parse(serve(['/X'], () => message))).rejects.toThrow(/limit|chunk/u);
});

test('the receiving worker stops a warning flood', async () => {
	const { port1, port2 } = new MessageChannel();
	const result = parse(port2);
	for (let i = 0; i < 101; i++) {
		port1.postMessage({ kind: 'warning', message: 'Oops' }, []);
	}
	port1.postMessage({ kind: 'index', names: [] }, []);
	await expect(result).rejects.toThrow(/Too many parser warnings/u);
	port1.close();
});

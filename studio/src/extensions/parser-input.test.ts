import { expect, test } from 'vite-plus/test';
import { probeRecording } from './parser-input';

const encode = (text: string) => new TextEncoder().encode(text);

test('a streaming detector sees its prefix before EOF and the parser receives every byte once', async () => {
	const { readable, writable } = new TransformStream<Uint8Array<ArrayBuffer>>();
	const writer = writable.getWriter();
	const pending = probeRecording('recording.CSV', readable, [32], new AbortController().signal);
	await writer.write(encode('timestamp,speed\r'));
	await writer.write(encode('\n0,1.1\n1,2.2\n2,3.3\n3,4.4'));
	const result = await pending;
	expect(result.prefix).toHaveLength(32);
	expect(result.format).toBeUndefined();
	const text = new Response(await result.contents()).text();
	await writer.write(encode('\n4,5.5'));
	await writer.close();
	expect(await text).toBe('timestamp,speed\r\n0,1.1\n1,2.2\n2,3.3\n3,4.4\n4,5.5');
});

test('random access detectors share the complete download and preserve built-in detection', async () => {
	const input = new File(['WPILOGdata'], 'wrong.csv');
	const result = await probeRecording(input.name, input.stream(), [null, 64], new AbortController().signal);
	expect(result.format).toBe('wpilog');
	expect(result.file()).toBe(result.file());
	expect(await (await result.file()).text()).toBe('WPILOGdata');
});

test('canceling while probing releases the download', async () => {
	const controller = new AbortController();
	let canceled = false;
	const input = new ReadableStream<Uint8Array<ArrayBuffer>>({
		cancel() {
			canceled = true;
		},
	});
	const detect = probeRecording('slow.csv', input, [32], controller.signal);
	controller.abort();
	await expect(detect).rejects.toMatchObject({ name: 'AbortError' });
	expect(canceled).toBe(true);
});

test.each([{ prefixes: [null] }, { prefixes: [32, null] }])(
	'a full-file probe leaves reusable bytes for the selected parser (%s)',
	async ({ prefixes }) => {
		const file = new File(['timestamp,speed\n1,2'], 'drive.csv');
		const probe = await probeRecording(file.name, file.stream(), prefixes, new AbortController().signal);
		const detected = await probe.file();
		expect(await probe.contents()).toBe(detected);
		expect(await detected.text()).toBe(await file.text());
	},
);

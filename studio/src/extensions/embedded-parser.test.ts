import { expect, test } from 'vite-plus/test';
import { addEmbeddedLogs } from '@/data/embedded-logs';
import { ParserOutput } from '@/data/parser-output';
import { selectMatch } from './embedded-parser';
import type { ParserSession } from './log-parsers';
import { queue } from './choose-parser';

function parser(key: string): ParserSession {
	const { port1, port2 } = new MessageChannel();
	const controller = new AbortController();
	port1.addEventListener('message', ({ data }: MessageEvent<{ kind: string }>) => {
		if (key === 'broken') {
			port1.postMessage({ kind: 'error', message: 'Bad frame' }, []);
		} else if (data.kind === 'parse') {
			port1.postMessage({ kind: 'index', names: ['/Angle'] }, []);
		} else {
			port1.postMessage(
				{ kind: 'column', clock: 0, batch: { name: '/Angle', type: 'double', timestamps: [1], values: [42] } },
				[],
			);
		}
	});
	port1.start();
	return {
		name: 'Reader',
		extension: key,
		key,
		id: 'reader',
		port: port2,
		signal: controller.signal,
		stop: () => {
			controller.abort();
			port1.close();
		},
		stream: false,
	};
}

test('matching siblings share a choice and a retry but use their own detected sessions', async () => {
	const log = new ParserOutput('parent').finish();
	const parent = new AbortController();
	const selections = new Map<string, Promise<string | undefined>>();
	for (const name of ['/Left', '/Right']) {
		log.embeddedLogs.push({ name, format: 'test', bytes: new Uint8Array([1]), captures: [{ end: 1, time: 10 }] });
	}
	const sessions = [parser('broken'), parser('working'), parser('working'), parser('broken')];
	const prompts: [string[], string | undefined][] = [];
	const subscription = queue.subscribe(() => {
		for (const request of queue.get()) {
			prompts.push([request.choices.map((choice) => choice.extension!), request.error]);
			queueMicrotask(() => request.finish(0));
		}
	});
	try {
		await addEmbeddedLogs(log, ['.test'], (file, port) => {
			void selectMatch(file.name, port, parent.signal, selections, sessions.splice(0, 2)).finally(() => port.close());
		});
	} finally {
		subscription.unsubscribe();
		parent.abort();
	}
	expect(prompts).toEqual([
		[['broken', 'working'], undefined],
		[['working'], expect.stringContaining('Bad frame')],
	]);
	expect(log.entries.get('/Left/Angle')?.samples.value(0)).toBe(42);
	expect(log.entries.get('/Right/Angle')?.samples.value(0)).toBe(42);
});

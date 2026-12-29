// oxlint-disable landmines/no-cold-import-in-test -- Parsers are ready below, and no test loads a log or connects
import { expect, test, vi } from 'vite-plus/test';
import { parsersReady } from '@/extensions/log-parsers';
import type { Run } from '@/sync/runs';
import { DataSet } from './data-set';
import { openFetchedLog, openLog, openLogStream, openPendingLog } from './source';
import { highlightedSourceStore, type LogSource, sourcesStore, sourceState, updateSources } from './source-store';

await parsersReady();

test('opening a file that became unreadable reports the error to the caller', async () => {
	class UnreadableFile extends File {
		override slice(): Blob {
			throw new DOMException('File access lost', 'NotReadableError');
		}
	}
	const file = new UnreadableFile(['WPILOG'], 'unreadable.wpilog');
	const errors: string[] = [];
	expect(
		await openLog(file, (message) => {
			errors.push(message);
		}),
	).toBe(false);
	expect(errors).toEqual(['Check that you still have permission to read the file, then open it again.']);
});

const name = 'qual12.wpilog';
const offset = 5_000_000;
const run: Run = {
	folder: '',
	start: 0,
	match: undefined,
	kind: 'other',
	event: undefined,
	logs: [],
	videos: [],
};

const hiddenLog = (id: string, fileName: string): LogSource => ({
	type: 'log',
	id,
	fileName,
	status: 'loaded',
	hidden: true,
	manualOffset: true,
});

/** Open a visible log, then `qual12.wpilog` and another log, both hidden */
function openHiddenLogs(onTestFinished: (callback: () => void) => void) {
	// oxlint-disable-next-line landmines/no-test-doubles -- Publishing source data needs a browser frame in Node tests
	vi.stubGlobal('requestAnimationFrame', queueMicrotask);
	const logs: LogSource[] = [
		{ ...hiddenLog('shown', 'qual11.wpilog'), hidden: false },
		hiddenLog('again', name),
		hiddenLog('other', 'qual13.wpilog'),
	];
	for (const { id } of logs) {
		const data = new DataSet(() => {});
		data.addSample(data.addEntry('/speed', 'double'), 0, 1);
		data.shift(offset);
		sourceState.logData.set(id, data);
	}
	updateSources({ logs });
	highlightedSourceStore.set(undefined);
	onTestFinished(() => {
		updateSources({ logs: [] });
		for (const { id } of logs) {
			sourceState.logData.delete(id);
		}
		highlightedSourceStore.set(undefined);
		vi.unstubAllGlobals();
	});
	return { logs, data: new Map(sourceState.logData) };
}

/** Expect `qual12.wpilog` to be shown and highlighted, with nothing else changed */
function expectRevealed({ logs, data }: ReturnType<typeof openHiddenLogs>, changes: Partial<LogSource> = {}) {
	expect(sourcesStore.get().logs).toEqual(logs.with(1, { ...logs[1]!, hidden: false, ...changes }));
	expect(highlightedSourceStore.get()).toEqual({ id: 'again', count: 1 });
	expect(sourceState.logData).toEqual(data);
	expect([...sourceState.logData.values()].map((set) => set.offset)).toEqual([offset, offset, offset]);
}

test('opening a hidden log from a file again shows it without reading the file', async ({ onTestFinished }) => {
	const opened = openHiddenLogs(onTestFinished);
	const file = new File(['WPILOG'], name);
	file.slice = () => {
		throw new Error('The file was read again');
	};
	expect(await openLog(file)).toBe(true);
	expectRevealed(opened);
});

test('a log opened and hidden while the same file is checked is shown', async ({ onTestFinished }) => {
	let opened: ReturnType<typeof openHiddenLogs> | undefined;
	const file = new File(['WPILOG'], name);
	file.slice = (...range) => {
		opened ??= openHiddenLogs(onTestFinished);
		return new Blob(['WPILOG']).slice(...range);
	};
	expect(await openLog(file)).toBe(true);
	expectRevealed(opened!);
});

test("opening a run shows its hidden log and keeps the run's details", ({ onTestFinished }) => {
	const opened = openHiddenLogs(onTestFinished);
	expect(openPendingLog(name, undefined, run)).toBeUndefined();
	expectRevealed(opened, { run });
});

test('opening a hidden log from a URL again shows it and cancels the download', ({ onTestFinished }) => {
	const opened = openHiddenLogs(onTestFinished);
	let canceled = 0;
	const stream = openLogStream({
		name,
		totalBytes: 100,
		onCancel: () => {
			canceled++;
		},
	});
	expect(stream.id).toBe('again');
	expect(stream.isActive()).toBe(false);
	expect(canceled).toBe(1);
	expectRevealed(opened);
});

test('opening a hidden log a worker is downloading shows it and stops the worker', ({ onTestFinished }) => {
	const opened = openHiddenLogs(onTestFinished);
	let stopped = 0;
	const id = openFetchedLog({
		fileName: name,
		totalBytes: 100,
		attach: () => {
			throw new Error('The download was loaded');
		},
		stop: () => {
			stopped++;
		},
	});
	expect(id).toBe('again');
	expect(stopped).toBe(1);
	expectRevealed(opened);
});

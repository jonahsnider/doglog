import { expect, test } from 'vite-plus/test';
import { DataLogWriter, isDataRecord, parseDataLog } from 'wpilog-parser';
import { DataSet } from './data-set';
import { fakeNt } from './fake-nt';
import { connectLive } from './live-source';
import { parseLog } from './log-reader';
import { hiddenEntries, Recorder } from './recorder';

test('Driver Station writes stay on the robot recording clock across DS reconnects', async () => {
	const data = new DataSet(() => {});
	const writer = new DataLogWriter();
	const recording = new Recorder(writer, '10.5.81.2');
	const robot = fakeNt();
	const robotStart = robot.nt.serverTime()!;
	const stopRobot = connectLive(robot.nt, data, recording, () => {});
	await Promise.resolve();
	const ds = fakeNt();
	let connected!: (value: boolean) => void;
	ds.nt.onConnectedChange = (listener) => {
		connected = listener;
		return () => {};
	};
	let clock = 800_000_000;
	ds.nt.serverTime = () => clock;
	const stopDs = connectLive(ds.nt, data, recording, undefined, 'ds');
	const name = '/Dscomm/Display/AnsiText';
	const path = `/DS:${name}`;
	const { options, listener } = ds.subscriptions.get('/')!;
	expect(options.all).toBe(true);
	connected(true);
	listener.announce?.({ name, type: 'string', properties: {} });
	listener.value?.(name, 'string', 'Ready: NO ', clock);
	connected(false);
	clock = 10;
	connected(true);
	listener.value?.(name, 'string', '\u001B[1;8HYES', clock);
	stopDs();
	expect(data.disconnectedTimes()).toEqual([]);
	expect(data.entries.has(name)).toBe(false);
	const samples = data.entries.get(path)!.samples;
	expect(samples.values()).toEqual(['Ready: NO ', '\u001B[1;8HYES']);
	stopRobot();
	writer.close();
	const bytes = new Uint8Array(await new Response(writer.readable).arrayBuffer());
	const log = parseLog(bytes, () => {});
	const replay = log.entries.get(path)!.samples;
	expect(replay.values()).toEqual(samples.values());
	for (const index of [0, 1]) {
		expect(replay.timestamps[index]).toBe(Math.round(samples.timestamps[index]! - data.start! + robotStart));
	}
	const statuses = [...parseDataLog(bytes)]
		.filter((record) => isDataRecord(record))
		.filter((record) => record.entry.name === hiddenEntries.status);
	expect(statuses).toHaveLength(2);
});

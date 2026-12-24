import { expect, test, vi } from 'vite-plus/test';
import { DataLogWriter, isDataRecord, parseDataLog } from 'wpilog-parser';
import { createDashboard, deleteDashboard, updateDashboard } from '@/dashboards/dashboards';
import { DataSet } from '@/data/data-set';
import { stringChoosers } from '@/data/string-choosers';
import { connectLive } from '@/data/live-source';
import { parseLog } from '@/data/log-reader';
import { Recorder, type RecordingEvent } from '@/data/recorder';
import { closeLive, disconnect as disconnectSource, getSources } from '@/data/source';
import { sourceState, updateSources } from '@/data/source-store';
import { adoptLive } from '@/data/source-transfer';
import { fakeNt } from './fake-nt';
import { createPane } from '@doglog/dashboards/panes/layout';
import { settingsStore, updateSettings } from '@/settings';
import { getTimeline, seek } from '@/timeline/timeline';
import { createWidget, setBoundEntries } from '@doglog/dashboards/widgets/bindings';
import { getViewRange, resetView, zoomTime } from '@/widgets/graph/view';
import { applyTunables, findTunables } from '@/tuning/tunables';
import { defaultWidget, getWidgetType } from '@/widgets/registry';

test.for([
	{ session: 'never connected', status: 'connecting', start: undefined, remainingStatus: undefined },
	{ session: 'connected without receiving samples', status: 'connected', start: 0, remainingStatus: 'disconnected' },
] as const)(
	'disconnecting a moved live session that $session',
	({ status, start, remainingStatus }, { onTestFinished }) => {
		// oxlint-disable-next-line landmines/no-test-doubles -- Publishing source data needs a browser frame in Node tests
		vi.stubGlobal('requestAnimationFrame', queueMicrotask);
		onTestFinished(() => {
			closeLive();
			vi.unstubAllGlobals();
		});
		const data = new DataSet(() => {}).toTransfer();
		expect(
			adoptLive({
				live: { type: 'live', host: 'localhost', status },
				data: { ...data, start },
			}),
		).toBe(true);
		expect(getSources().live?.status).toBe('reconnecting');

		disconnectSource();

		expect(getSources().live?.status).toBe(remainingStatus);
	},
);

test('after clearing live data, the graph window only pans for seeks outside it', ({ onTestFinished }) => {
	// oxlint-disable-next-line landmines/no-test-doubles -- Publishing source data needs a browser frame in Node tests
	vi.stubGlobal('requestAnimationFrame', queueMicrotask);
	const live = new DataSet(() => {});
	live.extendTimeRange(10_000_000, 70_000_000);
	adoptLive({ live: { type: 'live', host: 'localhost', status: 'disconnected' }, data: live.toTransfer() });
	const log = new DataSet(() => {});
	log.extendTimeRange(10_000_000, 130_000_000);
	sourceState.logData.set('reference', log);
	updateSources({ logs: [{ type: 'log', id: 'reference', fileName: 'reference.wpilog', status: 'loaded' }] });
	onTestFinished(() => {
		closeLive();
		sourceState.logData.delete('reference');
		updateSources({ logs: [] });
		resetView();
		vi.unstubAllGlobals();
	});
	zoomTime(70_000_000, 2 / 3);

	closeLive();

	expect(getTimeline()).toMatchObject({ time: 70_000_000, playback: 'paused' });
	expect(getViewRange()).toEqual({ start: 60_000_000, end: 80_000_000 });
	seek(76_000_000);
	expect(getTimeline().time).toBe(76_000_000);
	expect(getViewRange()).toEqual({ start: 60_000_000, end: 80_000_000 });
	// Seeking outside it pans it to center the cursor, keeping the zoom
	seek(105_000_000);
	expect(getViewRange()).toEqual({ start: 95_000_000, end: 115_000_000 });
	seek(128_000_000);
	expect(getViewRange()).toEqual({ start: 110_000_000, end: 130_000_000 });
});

test('only a direct live tunable defaults to Tuning', ({ onTestFinished }) => {
	// oxlint-disable-next-line landmines/no-test-doubles -- Publishing source data needs a browser frame in Node tests
	vi.stubGlobal('requestAnimationFrame', queueMicrotask);
	onTestFinished(() => {
		closeLive();
		vi.unstubAllGlobals();
	});
	const data = new DataSet(() => {});
	const gain = data.addEntry('/Tuning/Arm/kP', 'double');
	data.addSample(gain, 1, 2);
	data.publish();
	adoptLive({ live: { type: 'live', host: 'localhost', status: 'disconnected' }, data: data.toTransfer() });
	const live = sourceState.liveData!.entries.get(gain.name)!;
	expect(defaultWidget(live)?.type).toBe('tuning');
	expect(defaultWidget(gain)?.type).toBe('graph');
	updateSources({ live: { type: 'live', host: 'relay:robot', status: 'connected' } });
	expect(defaultWidget(live)?.type).toBe('graph');
});

test('tuning writes to the live topic and ignores its logged copy', async ({ onTestFinished }) => {
	const data = new DataSet(() => {});
	const { nt, subscriptions } = fakeNt();
	const writes = new Map<string, unknown>();
	nt.setValue = (name, value) => {
		writes.set(name, value);
	};
	onTestFinished(connectLive(nt, data, new Recorder(new DataLogWriter(), 'localhost'), () => {}));
	await Promise.resolve();

	const { listener } = subscriptions.get('/')!;
	for (const name of ['/Tuning/Drive/kP', '/AdvantageKit/DashboardInputs/Tuning/Drive/kP']) {
		listener.announce?.({ name, type: 'double', properties: {} });
		listener.value?.(name, 'double', 0.2, 1);
	}
	const tunables = findTunables([...data.entries.values()]);
	expect(tunables).toMatchObject([{ table: 'Drive', label: 'kP' }]);
	await applyTunables(tunables, { '/Tuning/Drive/kP': 0.5 });
	expect(writes).toEqual(new Map([['/Tuning/Drive/kP', 0.5]]));
	listener.properties?.('/Tuning/Drive/kP', { mutable: false });
	await expect(applyTunables(tunables, { '/Tuning/Drive/kP': 1 })).rejects.toThrow('/Tuning/Drive/kP');
	expect(writes.get('/Tuning/Drive/kP')).toBe(0.5);
});

test('a live session prioritizes the topics behind dashboard fields but still records background data', async ({
	onTestFinished,
}) => {
	const data = new DataSet(() => {});
	const events: RecordingEvent[] = [];
	const { nt, subscriptions, state } = fakeNt();
	const before = settingsStore.get().reduceLiveBandwidth;
	updateSettings({ reduceLiveBandwidth: true });
	const widget = createWidget(getWidgetType('graph')!, ['/Drive/Modules/0/speed', '/Drive/Heading']);
	const pane = { ...createPane(), widget };
	const dashboard = createDashboard('top', { layout: pane });
	const disconnect = connectLive(
		nt,
		data,
		{
			record(event) {
				events.push(event);
			},
		},
		() => {},
	);
	onTestFinished(() => {
		disconnect();
		deleteDashboard(dashboard.id);
		updateSettings({ reduceLiveBandwidth: before });
	});

	const { options, listener } = subscriptions.get('/')!;
	expect(options).toMatchObject({ periodic: 2 });
	expect(options.all).not.toBe(true);
	await Promise.resolve();
	listener.announce?.({ name: '/AdvantageKit/Drive/Modules', type: 'struct:SwerveModuleState[]', properties: {} });
	listener.announce?.({ name: '/Drive/HeadingRaw', type: 'double', properties: {} });
	listener.value?.('/Drive/HeadingRaw', 'double', 31, 1);
	await Promise.resolve();
	expect(state.priority).toMatchObject({ topics: ['/AdvantageKit/Drive/Modules', '/Drive/Heading'] });
	expect(data.entries.get('/Drive/HeadingRaw')?.samples.values()).toEqual([31]);
	expect(events).toContainEqual({
		type: 'value',
		name: '/Drive/HeadingRaw',
		topicType: 'double',
		value: 31,
		serverTime: 1,
	});

	listener.announce?.({ name: '/Scheduler', type: 'proto:wpi.proto.ProtobufScheduler', properties: {} });
	updateDashboard(dashboard.id, (current) => ({
		...current,
		layout: setBoundEntries(current.layout, pane.id, ['/Drive/HeadingRaw', '/Scheduler']),
	}));
	await Promise.resolve();
	expect(state.priority).toMatchObject({ topics: ['/Drive/HeadingRaw', '/Scheduler', '/Scheduler/Events'] });

	updateSettings({ reduceLiveBandwidth: false });
	await Promise.resolve();
	expect(state.priority).toBe('full');
	expect(data.entries.get('/Drive/HeadingRaw')?.samples.values()).toEqual([31]);
});

// WPILib's geometry2d.proto, encoded by protoc, as robots publish it to `/.schema/proto:geometry2d.proto`
const geometry2d = Uint8Array.from(
	atob(
		'ChBnZW9tZXRyeTJkLnByb3RvEgl3cGkucHJvdG8iMwoVUHJvdG9idWZUcmFuc2xhdGlvbjJkEgwKAXgYASABKAFSAXgSDAoBeRgCIAEoAVIBeSIqChJQcm90b2J1ZlJvdGF0aW9uMmQSFAoFdmFsdWUYASABKAFSBXZhbHVlIo8BCg5Qcm90b2J1ZlBvc2UyZBJCCgt0cmFuc2xhdGlvbhgBIAEoCzIgLndwaS5wcm90by5Qcm90b2J1ZlRyYW5zbGF0aW9uMmRSC3RyYW5zbGF0aW9uEjkKCHJvdGF0aW9uGAIgASgLMh0ud3BpLnByb3RvLlByb3RvYnVmUm90YXRpb24yZFIIcm90YXRpb24ilAEKE1Byb3RvYnVmVHJhbnNmb3JtMmQSQgoLdHJhbnNsYXRpb24YASABKAsyIC53cGkucHJvdG8uUHJvdG9idWZUcmFuc2xhdGlvbjJkUgt0cmFuc2xhdGlvbhI5Cghyb3RhdGlvbhgCIAEoCzIdLndwaS5wcm90by5Qcm90b2J1ZlJvdGF0aW9uMmRSCHJvdGF0aW9uIkkKD1Byb3RvYnVmVHdpc3QyZBIOCgJkeBgBIAEoAVICZHgSDgoCZHkYAiABKAFSAmR5EhYKBmR0aGV0YRgDIAEoAVIGZHRoZXRhIngKE1Byb3RvYnVmUmVjdGFuZ2xlMmQSMQoGY2VudGVyGAEgASgLMhkud3BpLnByb3RvLlByb3RvYnVmUG9zZTJkUgZjZW50ZXISFgoGeFdpZHRoGAIgASgBUgZ4V2lkdGgSFgoGeVdpZHRoGAMgASgBUgZ5V2lkdGgiggEKEVByb3RvYnVmRWxsaXBzZTJkEjEKBmNlbnRlchgBIAEoCzIZLndwaS5wcm90by5Qcm90b2J1ZlBvc2UyZFIGY2VudGVyEhwKCXhTZW1pQXhpcxgCIAEoAVIJeFNlbWlBeGlzEhwKCXlTZW1pQXhpcxgDIAEoAVIJeVNlbWlBeGlzQhoKGGVkdS53cGkuZmlyc3QubWF0aC5wcm90b2IGcHJvdG8z',
	),
	(char) => char.codePointAt(0) ?? 0,
);
// A `wpi.proto.ProtobufPose2d` of `translation { x: 1.5 y: -2 } rotation { value: 3 }`
const pose = Uint8Array.from('0a1209000000000000f83f1100000000000000c01209090000000000000840'.match(/../gu)!, (byte) =>
	Number.parseInt(byte, 16),
);

/** Data records of an entry in a log */
function recordsOf(bytes: Uint8Array, name: string) {
	return [...parseDataLog(bytes)].filter((record) => isDataRecord(record) && record.entry.name === name);
}

test('a live session decodes protobuf values that arrived before their schema, and records the schema once', async () => {
	const data = new DataSet(() => {});
	const writer = new DataLogWriter();
	const { nt, subscriptions } = fakeNt();
	const disconnect = connectLive(nt, data, new Recorder(writer, 'localhost'), () => {});
	await Promise.resolve();

	const { listener } = subscriptions.get('/')!;
	listener.announce?.({ name: '/Pose', type: 'proto:wpi.proto.ProtobufPose2d', properties: {} });
	listener.value?.('/Pose', 'proto:wpi.proto.ProtobufPose2d', pose, 5);
	expect(data.entries.get('/Pose')?.samples.length).toBe(0);

	// The server sends the schema to both subscriptions
	const schemaName = '/.schema/proto:geometry2d.proto';
	listener.value?.(schemaName, 'proto:FileDescriptorProto', geometry2d, 2);
	subscriptions.get('/.schema/proto:')!.listener.value?.(schemaName, 'proto:FileDescriptorProto', geometry2d, 2);

	const decoded = { translation: { x: 1.5, y: -2 }, rotation: { value: 3 } };
	const { samples } = data.entries.get('/Pose')!;
	expect(samples.values()).toEqual([decoded]);
	// When it arrived, 4 µs after connecting on the server's clock
	expect(samples.timestamps[0]! - data.start!).toBe(4);
	data.publish();
	expect(data.entries.get('/Pose/translation/y')?.samples.values()).toEqual([-2]);

	disconnect();
	writer.close();
	const bytes = new Uint8Array(await new Response(writer.readable).arrayBuffer());
	expect(
		parseLog(bytes, () => {})
			.entries.get('/Pose')
			?.samples.values(),
	).toEqual([decoded]);
	expect(recordsOf(bytes, schemaName)).toHaveLength(1);
});

test("Systemcore's own server is read under /Systemcore, and the session is disconnected until robot code connects", async ({
	onTestFinished,
}) => {
	const data = new DataSet(() => {});
	const recording = { record: () => {} };
	const before = settingsStore.get().reduceLiveBandwidth;
	updateSettings({ reduceLiveBandwidth: true });
	const pane = {
		...createPane(),
		widget: createWidget(getWidgetType('graph')!, ['/Systemcore/sys/cpu', '/Arm/Angle']),
	};
	const dashboard = createDashboard('top', { layout: pane });
	const systemcore = fakeNt();
	const stopSystemcore = connectLive(systemcore.nt, data, recording, () => {}, 'systemcore');
	onTestFinished(() => {
		stopSystemcore();
		deleteDashboard(dashboard.id);
		updateSettings({ reduceLiveBandwidth: before });
	});
	await Promise.resolve();

	const { listener } = systemcore.subscriptions.get('/')!;
	listener.value?.('/sys/cpu', 'double', 12, 1);
	await Promise.resolve();
	expect(data.entries.get('/Systemcore/sys/cpu')?.samples.values()).toEqual([12]);
	expect(data.entries.has('/sys/cpu')).toBe(false);
	// Asked for by the names Systemcore's server uses, and only its own
	expect(systemcore.state.priority).toMatchObject({ topics: ['/sys/cpu'], prefixes: ['/Netcomm/Control/'] });
	expect(data.disconnectedTimes()).toEqual([{ start: data.start, end: Number.POSITIVE_INFINITY }]);

	const robotCode = fakeNt();
	const stopRobotCode = connectLive(robotCode.nt, data, recording, () => {});
	onTestFinished(stopRobotCode);
	await Promise.resolve();
	expect(data.gaps).toHaveLength(1);
	expect(data.gaps[0]!.start).toBe(data.start);
	expect(data.disconnectedTimes()).toEqual(data.gaps);
});

test('a live chooser follows robot confirmation and disappears with its table', async ({ onTestFinished }) => {
	const { nt, subscriptions } = fakeNt();
	const disconnect = connectLive(nt, new DataSet(() => {}), new Recorder(new DataLogWriter(), 'localhost'), () => {});
	onTestFinished(disconnect);
	await Promise.resolve();
	const { listener } = subscriptions.get('/')!;
	const path = '/SmartDashboard/Autos/SelectedAuto';
	listener.value?.(`${path}/options`, 'string[]', ['Idle', 'Left'], 1);
	listener.value?.(`${path}/default`, 'string', 'Idle', 2);
	expect(stringChoosers.get()).toEqual([]);
	listener.value?.(`${path}/.type`, 'string', 'String Chooser', 3);
	expect(stringChoosers.get()).toEqual([{ path, options: ['Idle', 'Left'], value: 'Idle' }]);
	listener.value?.(`${path}/selected`, 'string', 'Left', 4);
	expect(stringChoosers.get()[0]?.value).toBe('Idle');
	listener.value?.(`${path}/active`, 'string', 'Left', 5);
	expect(stringChoosers.get()[0]?.value).toBe('Left');
	listener.unannounce?.(`${path}/.type`);
	expect(stringChoosers.get()).toEqual([]);
});

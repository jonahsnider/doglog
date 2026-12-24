import { expect, test } from 'vite-plus/test';
import { DataLogWriter, isDataRecord, parseDataLog } from 'wpilog-parser';
import { DataSet } from '@/data/data-set';
import { connectLive } from '@/data/live-source';
import { parseLog } from '@/data/log-reader';
import { Recorder } from '@/data/recorder';
import { fakeNt } from './fake-nt';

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

test.for([
	'/.schema/proto:geometry2d.proto',
	'/AdvantageKit/.schema/proto:geometry2d.proto',
	'/Robot/Descriptors/Geometry',
])('decodes pending protobuf values and records %s once', async (schemaName) => {
	const data = new DataSet(() => {});
	const writer = new DataLogWriter();
	const { nt, subscriptions } = fakeNt();
	const disconnect = connectLive(nt, data, new Recorder(writer, 'localhost'), () => {});
	await Promise.resolve();

	const { listener } = subscriptions.get('/')!;
	listener.announce?.({ name: '/Pose', type: 'proto:wpi.proto.ProtobufPose2d', properties: {} });
	listener.value?.('/Pose', 'proto:wpi.proto.ProtobufPose2d', pose, 5);
	expect(data.entries.get('/Pose')?.samples.length).toBe(0);

	// A reconnect can replay the same descriptor.
	listener.announce?.({ name: schemaName, type: 'proto:FileDescriptorProto', properties: {} });
	for (const time of [2, 6]) {
		for (const [, sub] of [...subscriptions].filter(([path]) => schemaName.startsWith(path))) {
			sub.listener.value?.(schemaName, 'proto:FileDescriptorProto', geometry2d, time);
		}
	}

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
	const log = parseLog(bytes, () => {});
	expect(log.entries.has(schemaName)).toBe(false);
	expect(log.entries.get('/Pose')?.samples.values()).toEqual([decoded]);
	expect(data.entries.has(schemaName)).toBe(false);
	expect(recordsOf(bytes, schemaName)).toHaveLength(1);
});

test.for(['', '/AdvantageKit', '/Robot/Drive'])(
	'decodes a live pose from %s/.schema and reopens the recording',
	async (table) => {
		const data = new DataSet(() => {});
		const writer = new DataLogWriter();
		const { nt, subscriptions } = fakeNt();
		const disconnect = connectLive(nt, data, new Recorder(writer, 'localhost'), () => {});
		await Promise.resolve();
		const name = '/AdvantageKit/RobotState/Pose';
		const { listener } = subscriptions.get('/')!;
		listener.value?.(name, 'struct:Pose2d', new Uint8Array(new Float64Array([1.5, -2, 3]).buffer), 5);
		for (const [type, schema] of Object.entries({
			Pose2d: 'Translation2d translation;Rotation2d rotation',
			Translation2d: 'double x;double y',
			Rotation2d: 'double value',
		})) {
			const prefix = `${table}/.schema/struct:`;
			const topic = prefix + type;
			const bytes = new TextEncoder().encode(schema);
			listener.announce?.({ name: topic, type: 'structschema', properties: {} });
			listener.value?.(topic, 'structschema', bytes, 2);
			subscriptions.get(prefix)?.listener.value?.(topic, 'structschema', bytes, 2);
			expect(data.entries.has(topic)).toBe(false);
		}
		data.publish();
		expect(data.entries.get(`${name}/translation/y`)?.samples.values()).toEqual([-2]);
		disconnect();
		writer.close();
		const bytes = new Uint8Array(await new Response(writer.readable).arrayBuffer());
		const log = parseLog(bytes, () => {});
		expect(log.structSchemas.has('Pose2d')).toBe(true);
		expect(log.entries.has(`${table}/.schema/struct:Pose2d`)).toBe(false);
		expect(log.entries.get(name)?.samples.values()).toEqual([
			{ translation: { x: 1.5, y: -2 }, rotation: { value: 3 } },
		]);
	},
);

test.for(['/.schema/struct:Pose2d', '/Robot/.schema/proto:geometry2d.proto'])(
	'keeps ordinary samples at %s',
	async (name) => {
		const data = new DataSet(() => {});
		const writer = new DataLogWriter();
		const { nt, subscriptions } = fakeNt();
		const disconnect = connectLive(nt, data, new Recorder(writer, 'localhost'), () => {});
		await Promise.resolve();
		for (const [, sub] of [...subscriptions].filter(([path]) => name.startsWith(path))) {
			sub.listener.announce?.({ name, type: 'double', properties: {} });
			sub.listener.value?.(name, 'double', 1, 5);
			sub.listener.value?.(name, 'double', 2, 6);
		}
		expect(data.entries.get(name)?.samples.values()).toEqual([1, 2]);
		disconnect();
		writer.close();
		const bytes = new Uint8Array(await new Response(writer.readable).arrayBuffer());
		expect(
			parseLog(bytes, () => {})
				.entries.get(name)
				?.samples.values(),
		).toEqual([1, 2]);
	},
);

test('records distinct descriptors on one Systemcore topic separately from robot data', async () => {
	const data = new DataSet(() => {});
	const writer = new DataLogWriter();
	const recorder = new Recorder(writer, 'localhost');
	const robot = fakeNt();
	const system = fakeNt();
	const closeRobot = connectLive(robot.nt, data, recorder, () => {});
	const closeSystem = connectLive(system.nt, data, recorder, () => {}, 'systemcore');
	await Promise.resolve();
	robot.subscriptions.get('/')!.listener.value?.('/State', 'double', 7, 2);
	const { listener } = system.subscriptions.get('/')!;
	listener.announce?.({ name: '/State', type: 'proto:FileDescriptorProto', properties: {} });
	// A FileDescriptorProto with just the name "a.proto".
	const emptyFile = Uint8Array.of(10, 7, 97, 46, 112, 114, 111, 116, 111);
	for (const descriptor of [emptyFile, geometry2d, emptyFile.slice(), geometry2d.slice()]) {
		listener.value?.('/State', 'proto:FileDescriptorProto', descriptor, 3);
	}
	listener.value?.('/Pose', 'proto:wpi.proto.ProtobufPose2d', pose, 4);
	closeSystem();
	closeRobot();
	writer.close();
	const bytes = new Uint8Array(await new Response(writer.readable).arrayBuffer());
	expect(recordsOf(bytes, '/Systemcore/State')).toHaveLength(2);
	const log = parseLog(bytes, () => {});
	expect(log.entries.get('/State')?.samples.values()).toEqual([7]);
	expect(log.entries.get('/Systemcore/Pose')?.samples.value(0)).toMatchObject({ translation: { y: -2 } });
});

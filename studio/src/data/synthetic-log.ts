// oxlint-disable max-lines -- One table of the entries a robot logs, kept together so its mix is easy to compare with real logs
// Generates WPILOG files shaped like a robot's match log, for benchmarks.
// Format: https://github.com/wpilibsuite/allwpilib/blob/main/wpiutil/doc/datalog.adoc

const textEncoder = new TextEncoder();

/** Bytes needed to store `value` as an unsigned little-endian integer */
function byteLength(value: number): number {
	let length = 1;
	while (value >= 256 ** length) {
		length++;
	}
	return length;
}

/** Shared by the match-shaped and widget stress fixtures. */
export class LogWriter {
	readonly bytes: Uint8Array<ArrayBuffer>;
	readonly view: DataView;
	offset = 0;
	private nextEntryId = 1;

	constructor(capacity: number) {
		this.bytes = new Uint8Array(capacity);
		this.view = new DataView(this.bytes.buffer);
		this.writeBytes(textEncoder.encode('WPILOG'));
		this.view.setUint16(this.offset, 0x01_00, true);
		this.offset += 2;
		this.writeUint32(0);
	}

	private writeUint(value: number, length: number): void {
		let remaining = value;
		for (let i = 0; i < length; i++) {
			this.bytes[this.offset++] = remaining % 256;
			remaining = Math.floor(remaining / 256);
		}
	}

	private writeUint32(value: number): void {
		this.view.setUint32(this.offset, value, true);
		this.offset += 4;
	}

	private writeBytes(bytes: Uint8Array): void {
		this.bytes.set(bytes, this.offset);
		this.offset += bytes.length;
	}

	private writeString(value: string): void {
		const bytes = textEncoder.encode(value);
		this.writeUint32(bytes.length);
		this.writeBytes(bytes);
	}

	/** Write a record's header, the caller writes its `payloadSize` bytes of payload next */
	header(entryId: number, payloadSize: number, timestamp: number): void {
		const idLength = byteLength(entryId);
		const sizeLength = byteLength(payloadSize);
		const timestampLength = byteLength(timestamp);
		this.bytes[this.offset++] = (idLength - 1) | ((sizeLength - 1) << 2) | ((timestampLength - 1) << 4);
		this.writeUint(entryId, idLength);
		this.writeUint(payloadSize, sizeLength);
		this.writeUint(timestamp, timestampLength);
	}

	start(name: string, type: string): number {
		const id = this.nextEntryId++;
		const nameSize = textEncoder.encode(name).length;
		const typeSize = textEncoder.encode(type).length;
		this.header(0, 1 + 4 + 4 + nameSize + 4 + typeSize + 4, 0);
		this.bytes[this.offset++] = 0;
		this.writeUint32(id);
		this.writeString(name);
		this.writeString(type);
		this.writeString('');
		return id;
	}

	/** A record of `count` doubles, `value(j)` gives the `j`th */
	doubles(entryId: number, timestamp: number, count: number, value: (j: number) => number): void {
		this.header(entryId, count * 8, timestamp);
		for (let j = 0; j < count; j++) {
			this.view.setFloat64(this.offset, value(j), true);
			this.offset += 8;
		}
	}

	raw(entryId: number, timestamp: number, payload: Uint8Array): void {
		this.header(entryId, payload.length, timestamp);
		this.writeBytes(payload);
	}
}

/** Robot loop period in microseconds */
const loopPeriod = 20_000;

/** Loops between records for each rate, the robot loop runs at 50 Hz */
const hz50 = 1;
const hz25 = 2;
const hz10 = 5;
const hz5 = 10;
const hz2 = 25;
const hz1 = 50;
const hz05 = 100;
const hz02 = 250;
/** Values that rarely change, logged when they do */
const sparse = 1000;

const schemas = {
	Rotation2d: 'double value',
	Translation2d: 'double x;double y',
	Pose2d: 'Translation2d translation;Rotation2d rotation',
	Translation3d: 'double x;double y;double z',
	Quaternion: 'double w;double x;double y;double z',
	Rotation3d: 'Quaternion q',
	Pose3d: 'Translation3d translation;Rotation3d rotation',
	SwerveModuleState: 'double speed;Rotation2d angle',
	ChassisSpeeds: 'double vx;double vy;double omega',
	AimingParameters: 'float64 goalAngle;float64 distance;float64 tolerance;float64 feedforward;',
	TrackedObject: 'float64 expiresAt;Translation2d translation;float64 health;float64 size;float64 score;',
	CameraHealth: 'enum {GOOD=0,OFFLINE=1,NO_TARGETS=2} int8 variant;',
	CameraState: 'enum {OFF=0,TAGS=1,OBJECTS=2} int8 variant;int32 pipelineIndex;',
	GamePieceCount: 'enum {LOW=0,MEDIUM=1,HIGH=2} int8 variant;',
	// Robot code can log a struct with no fields
	Marker: '',
};
/** Doubles in each struct made only of doubles */
const structDoubles = {
	Translation2d: 2,
	Pose2d: 3,
	Pose3d: 7,
	SwerveModuleState: 2,
	ChassisSpeeds: 3,
	AimingParameters: 4,
	TrackedObject: 6,
};

const subsystems = [
	'Drive',
	'Intake',
	'Shooter',
	'Elevator',
	'Vision',
	'Climber',
	'Feeder',
	'Hopper',
	'Superstructure',
];
const states = ['IDLE', 'INTAKING', 'SCORING', 'WAITING_FOR_TARGET', 'CLIMBING', 'EJECTING'].map((state) =>
	textEncoder.encode(state),
);
const warnings = [
	'Warning at edu.wpi.first.wpilibj.IterativeRobotBase.printLoopOverrunMessage(IterativeRobotBase.java:436): Loop time of 0.02s overrun\n',
	'Warning: CAN frame not received within timeout for device 14\n',
].map((text) => textEncoder.encode(text));
const alerts = [
	[],
	['camera-left has not seen a tag in the last 30 seconds'],
	['camera-left has not seen a tag in the last 30 seconds', 'camera-right has not seen a tag in the last 30 seconds'],
].map((strings) => {
	const encoded = strings.map((text) => textEncoder.encode(text));
	const bytes = new Uint8Array(4 + encoded.reduce((total, text) => total + 4 + text.length, 0));
	const view = new DataView(bytes.buffer);
	view.setUint32(0, encoded.length, true);
	let offset = 4;
	for (const text of encoded) {
		view.setUint32(offset, text.length, true);
		bytes.set(text, offset + 4);
		offset += 4 + text.length;
	}
	return bytes;
});
const radioStatus = textEncoder.encode(
	JSON.stringify({
		isConnected: true,
		connectedTimestamp: 1_712_345_678,
		ssid: 'FRC-0000',
		ipv4: '10.0.0.1',
		status: Array.from({ length: 24 }, (_, i) => ({ channel: i, rssi: -40 - i, noise: -95, quality: 100 - i })),
	}),
);

const wave = (loop: number, i: number) => Math.sin(loop / 50 + i);
const name = (i: number, field: string) => `/Robot/${subsystems[i % subsystems.length]}/${field}${i}`;

/** An entry and how often a robot logs it, `write` writes one record */
type Logged = { period: number; phase: number; write: (timestamp: number, loop: number) => void };

/**
 * A log of about `size` bytes, shaped like a match or practice log from a recent robot: a few hundred entries logged at
 * rates from 100 Hz to only when they change, nested and enum structs, variable-length struct arrays, string arrays,
 * joysticks, and field constants that were started but never logged. The mix of types and rates follows real logs.
 */
export function syntheticLog(size: number): Uint8Array<ArrayBuffer> {
	// The last loop can go past `size`
	const log = new LogWriter(size + 256 * 1024);
	const logged: Logged[] = [];
	let count = 0;
	/** Start an entry logged every `period` loops, spread so entries with the same period aren't all in one loop */
	const add = (entryName: string, type: string, period: number, write: (id: number, i: number) => Logged['write']) => {
		const id = log.start(entryName, type);
		const i = count++;
		logged.push({ period, phase: (i * 37) % period, write: write(id, i) });
	};

	// Started first so tests can rely on its ID
	add('/Robot/SystemStats/BatteryVoltage', 'double', hz50, (id) => (t, loop) => {
		log.doubles(id, t, 1, () => 12 + wave(loop, 0) / 2);
	});
	for (const [struct, schema] of Object.entries(schemas)) {
		log.raw(log.start(`/.schema/struct:${struct}`, 'structschema'), 0, textEncoder.encode(schema));
	}

	const numbers = (amount: number, period: number, type = 'double') => {
		for (let n = 0; n < amount; n++) {
			add(name(count, 'Value'), type, period, (id, i) =>
				type === 'int64'
					? (t, loop) => {
							log.header(id, 8, t);
							log.view.setBigInt64(log.offset, BigInt(Math.round(1000 * wave(loop, i))), true);
							log.offset += 8;
						}
					: (t, loop) => log.doubles(id, t, 1, () => wave(loop, i)),
			);
		}
	};
	const structs = (amount: number, struct: keyof typeof structDoubles, period: number, length?: number) => {
		for (let n = 0; n < amount; n++) {
			const array = length !== undefined;
			add(name(count, struct), `struct:${struct}${array ? '[]' : ''}`, period, (id, i) => (t, loop) => {
				// A length of 0 is an array that changes size, like tracked objects coming and going
				const elements = length === 0 ? 1 + ((loop + i) % 6) : (length ?? 1);
				log.doubles(id, t, elements * structDoubles[struct], (j) => wave(loop, i + j));
			});
		}
	};
	const byte = (amount: number, struct: 'CameraHealth' | 'GamePieceCount' | 'CameraState', period: number) => {
		for (let n = 0; n < amount; n++) {
			add(name(count, struct), `struct:${struct}`, period, (id, i) => (t, loop) => {
				const payloadSize = struct === 'CameraState' ? 5 : 1;
				log.header(id, payloadSize, t);
				log.bytes[log.offset] = (loop + i) % 3;
				if (payloadSize === 5) {
					log.view.setInt32(log.offset + 1, i % 4, true);
				}
				log.offset += payloadSize;
			});
		}
	};

	// Odometry runs on its own thread, faster than the robot loop
	for (let n = 0; n < 2; n++) {
		add(name(count, 'OdometryTimestamp'), 'double', hz50, (id, i) => (t, loop) => {
			log.doubles(id, t, 1, () => wave(loop, i));
			log.doubles(id, t + loopPeriod / 2, 1, () => wave(loop + 0.5, i));
		});
	}
	numbers(10, hz50);
	numbers(40, hz25);
	numbers(25, hz10);
	numbers(24, hz2);
	numbers(6, hz2, 'int64');
	numbers(16, hz05);
	numbers(4, hz05, 'int64');
	numbers(105, sparse);
	numbers(8, sparse, 'int64');

	add(
		'/Robot/Superstructure/Ready',
		'boolean',
		hz10,
		(id) => (t, loop) => log.raw(id, t, Uint8Array.of(loop % 30 < 15 ? 1 : 0)),
	);
	add(
		'/Robot/Intake/HasPiece',
		'boolean',
		hz2,
		(id) => (t, loop) => log.raw(id, t, Uint8Array.of(loop % 200 < 80 ? 1 : 0)),
	);
	for (let n = 0; n < 70; n++) {
		add(name(count, 'Flag'), 'boolean', sparse, (id, i) => (t, loop) => log.raw(id, t, Uint8Array.of((loop + i) % 2)));
	}

	add('/Robot/Console', 'string', hz2, (id, i) => (t, loop) => log.raw(id, t, warnings[(loop + i) % 2]!));
	for (let n = 0; n < 8; n++) {
		add(
			name(count, 'State'),
			'string',
			hz02,
			(id, i) => (t, loop) => log.raw(id, t, states[(loop + i) % states.length]!),
		);
	}
	for (let n = 0; n < 29; n++) {
		add(
			name(count, 'Mode'),
			'string',
			sparse,
			(id, i) => (t, loop) => log.raw(id, t, states[(loop + i) % states.length]!),
		);
	}
	add(
		'/Robot/Alerts/Warnings',
		'string[]',
		hz10,
		(id) => (t, loop) => log.raw(id, t, alerts[2 - (loop % 100 < 10 ? 1 : 0)]!),
	);
	for (let n = 0; n < 4; n++) {
		add(name(count, 'Alerts'), 'string[]', sparse, (id, i) => (t, loop) => log.raw(id, t, alerts[(loop + i) % 3]!));
	}
	add('/Robot/RadioStatus/StatusJson', 'json', 300, (id) => (t) => log.raw(id, t, radioStatus));

	for (let joystick = 0; joystick < 6; joystick++) {
		add(`/DS:joystick${joystick}/axes`, 'float[]', joystick === 0 ? 20 : sparse, (id, i) => (t, loop) => {
			log.header(id, 24, t);
			for (let j = 0; j < 6; j++) {
				log.view.setFloat32(log.offset, wave(loop, i + j), true);
				log.offset += 4;
			}
		});
		add(`/DS:joystick${joystick}/buttons`, 'boolean[]', sparse, (id, i) => (t, loop) => {
			log.raw(
				id,
				t,
				Uint8Array.from({ length: 12 }, (_, j) => (loop + i + j) % 2),
			);
		});
		add(`/DS:joystick${joystick}/povs`, 'int64[]', sparse, (id) => (t) => log.raw(id, t, new Uint8Array(8)));
	}

	structs(1, 'Pose2d', hz50);
	structs(4, 'Pose2d', hz25);
	structs(4, 'Pose2d', sparse);
	structs(2, 'AimingParameters', hz25);
	structs(1, 'Pose3d', hz25);
	structs(2, 'ChassisSpeeds', hz10);
	byte(4, 'CameraHealth', hz1);
	byte(4, 'CameraState', 500);
	byte(1, 'GamePieceCount', sparse);
	add('/Robot/Autos/Marker', 'struct:Marker', sparse, (id) => (t) => log.raw(id, t, new Uint8Array()));

	// Disabled for a second, then 15 seconds of auto and teleop after, like a match
	add('/DS:enabled', 'boolean', hz1, (id) => (t, loop) => log.raw(id, t, Uint8Array.of(loop >= hz1 ? 1 : 0)));
	add('/DS:autonomous', 'boolean', hz1, (id) => (t, loop) => log.raw(id, t, Uint8Array.of(loop < 16 * hz1 ? 1 : 0)));

	structs(1, 'TrackedObject', hz25, 0);
	structs(1, 'Pose2d', hz25, 0);
	structs(1, 'SwerveModuleState', hz25, 4);
	structs(1, 'SwerveModuleState', hz5, 4);
	structs(1, 'Pose3d', hz5, 2);
	structs(1, 'Translation2d', hz10, 10);
	structs(2, 'Translation2d', hz5, 10);
	structs(3, 'Translation2d', hz2, 10);
	structs(4, 'Translation2d', hz1, 10);
	structs(10, 'Translation2d', hz02, 10);

	// Logged once at startup
	const once: number[] = [];
	for (let n = 0; n < 13; n++) {
		once.push(log.start(name(n, 'Constants'), 'double[]'));
	}
	// Field constants, started but never logged
	for (let n = 0; n < 100; n++) {
		log.start(`/Robot/FieldConstants/Point${n}`, 'struct:Pose2d');
	}
	for (const id of once) {
		log.doubles(id, 0, 3, (j) => j);
	}

	for (let loop = 0; log.offset < size; loop++) {
		const timestamp = loop * loopPeriod;
		for (const { period, phase, write } of logged) {
			if (loop % period === phase) {
				write(timestamp, loop);
			}
		}
	}

	return log.bytes.subarray(0, log.offset);
}

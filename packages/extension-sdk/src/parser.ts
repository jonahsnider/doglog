import type * as Wpi from './wpilib.ts';
export type * from './wpilib.ts';

type MaybePromise<T> = T | Promise<T>;
type Scalar = {
	boolean: boolean;
	double: number;
	float: number;
	int: number;
	int64: number;
	string: string;
};
type Primitive = keyof Scalar;
export type EntryType = Primitive | `${Primitive}[]` | 'json' | `struct:${string}` | `proto:${string}`;
type Structures = {
	Translation2d: Wpi.Translation2d;
	Rotation2d: Wpi.Rotation2d;
	Pose2d: Wpi.Pose2d;
	Translation3d: Wpi.Translation3d;
	Quaternion: Wpi.Quaternion;
	Rotation3d: Wpi.Rotation3d;
	Pose3d: Wpi.Pose3d;
	Transform2d: Wpi.Transform2d;
	Transform3d: Wpi.Transform3d;
	ChassisSpeeds: Wpi.ChassisSpeeds;
	SwerveModuleState: Wpi.SwerveModuleState;
	SwerveModulePosition: Wpi.SwerveModulePosition;
};
type Structure<Name extends string> = Name extends keyof Structures ? Structures[Name] : object;
export type EntryValue<T extends EntryType> = T extends Primitive
	? Scalar[T]
	: T extends 'json'
		? string
		: T extends `${infer E extends Primitive}[]`
			? readonly Scalar[E][]
			: T extends `struct:${infer Name}[]`
				? readonly Structure<Name>[]
				: T extends `struct:${infer Name}`
					? Structure<Name>
					: T extends `proto:${string}[]`
						? readonly object[]
						: object;

type Metadata = Readonly<Record<string, unknown>>;
export type TimestampUnit = 's' | 'ms' | 'us' | 'ns';
type Clock = {
	/** Source time, in seconds by default. Columns can share the same immutable array. */
	readonly timestamps: Float64Array;
	readonly timestampUnit?: TimestampUnit;
	/** Byte offset after each record, for embedded alignment and file ordering. */
	readonly ends?: Float64Array;
};
export type ColumnValues<T extends EntryType> =
	| readonly EntryValue<T>[]
	| (T extends 'double' | 'float' | 'int' | 'int64' ? Float64Array | Float32Array | Int32Array : never)
	| (T extends 'string'
			? { readonly codes: Uint8Array | Uint16Array | Uint32Array; readonly dictionary: readonly string[] }
			: never);

export type LogEntry<T extends EntryType> = {
	/** Append one sample at the original source time in seconds. */
	append(timestamp: number, value: EntryValue<T>): void;
	/** Treat submitted buffers as immutable after this call. */
	appendBatch(batch: Clock & { readonly values: ColumnValues<T> }): void;
};
export type LogColumn<T extends EntryType> = Clock & {
	readonly name: string;
	readonly type: T;
	readonly metadata?: Metadata;
	/** Studio schedules dashboard columns first. Keep shared buffers intact until all reads finish. */
	read(): MaybePromise<ColumnValues<NoInfer<T>>>;
};
export type RecordingDetails = {
	/** ISO 8601 date and time with a UTC offset. */
	readonly start?: string;
	/** Recording duration in seconds. */
	readonly duration?: number;
	readonly event?: string;
	readonly match?: string;
	readonly team?: number;
	readonly auto?: boolean;
	readonly teleop?: boolean;
};
export type LogWriter = {
	/** Register a struct by name and field specification before writing its samples. */
	registerStruct(name: string, specification: string): void;
	setRecordingDetails(details: RecordingDetails): void;
	createEntry<T extends EntryType>(name: string, type: T, metadata?: Metadata): LogEntry<T>;
	registerColumn<T extends EntryType>(column: LogColumn<T>): void;
	setProgress(fraction: number): void;
	warn(message: string): void;
};

export type LogParser = {
	detect?(file: File): MaybePromise<boolean>;
	/** Request up to 1 MiB. The prefix can be shorter than the requested length at end of file. */
	detectPrefix?: { readonly bytes: number; test(prefix: Uint8Array): MaybePromise<boolean> };
	parse(file: File, log: LogWriter): MaybePromise<void>;
	parseStream?(stream: ReadableStream<Uint8Array<ArrayBuffer>>, log: LogWriter): MaybePromise<void>;
};

export function defineParser(parser: LogParser): LogParser {
	if (parser.detect && parser.detectPrefix) throw new Error('Choose either detect or detectPrefix.');
	if (
		parser.detectPrefix &&
		(!Number.isSafeInteger(parser.detectPrefix.bytes) ||
			parser.detectPrefix.bytes <= 0 ||
			parser.detectPrefix.bytes > 1024 * 1024)
	) {
		throw new Error('The detection prefix length must be a positive integer up to 1,048,576 bytes.');
	}
	return parser;
}

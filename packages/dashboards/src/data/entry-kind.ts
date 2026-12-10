// The kinds of entries, how values of each type are decoded, see `studio/src/data/samples.ts`

/** How an entry's values are decoded. Entries with the `unsupported` kind have no values and can't be bound to widgets. */
export const entryKinds = [
	'number',
	'boolean',
	'string',
	'number[]',
	'boolean[]',
	'string[]',
	'struct',
	'struct[]',
	'mechanism2d',
	'unsupported',
] as const;

export type EntryKind = (typeof entryKinds)[number];

/** What widgets read from an entry to pick its roles, without its values, see `Entry` in `studio/src/data/data-store.ts` */
export type EntryInfo = {
	/** Full name, ex. `/Robot/Arm/Angle` */
	readonly name: string;
	/** Type string from the source, ex. `double` or `struct:Pose2d` */
	readonly type: string;
	readonly kind: EntryKind;
	readonly metadata: Readonly<Record<string, unknown>>;
};

const protobufPrefix = 'proto:';

/** Synthesized type of computed entries, string entries with `formulaProperty` in their metadata, see `ComputedEntry` in Studio */
export const formulaType = 'formula';

/**
 * Type of a protobuf message's fields that are messages too. Values don't say which message they are, so they share a type.
 * See `protobufFieldType()` in `studio/src/data/field-entry.ts`.
 */
export const protobufMessageField = 'protobuf message';

/** The message of a protobuf entry, ex. `wpi.proto.ProtobufPose2d` for `proto:wpi.proto.ProtobufPose2d`, or `undefined` if it isn't one */
export function protobufMessage(type: string): string | undefined {
	return type.startsWith(protobufPrefix) ? type.slice(protobufPrefix.length) : undefined;
}

/** Get the kind of an entry from its WPILOG or NT4 type string, ex. `double`, `int64[]`, or `struct:Pose2d` */
export function getEntryKind(type: string): EntryKind {
	switch (type) {
		case 'boolean':
			return 'boolean';
		case 'double':
		case 'float':
		case 'int':
		case 'int64':
			return 'number';
		case 'string':
		case 'json':
		case formulaType:
			return 'string';
		case 'boolean[]':
			return 'boolean[]';
		case 'double[]':
		case 'float[]':
		case 'int[]':
		case 'int64[]':
			return 'number[]';
		case 'string[]':
			return 'string[]';
	}

	// Synthesized for groups of entries logged by a WPILib `Mechanism2d`, see `studio/src/data/mechanism.ts`
	if (type === 'Mechanism2d') {
		return 'mechanism2d';
	}

	if (type.startsWith('struct:')) {
		return type.endsWith('[]') ? 'struct[]' : 'struct';
	}

	// Decoded protobuf messages have named fields like structs
	if (type === protobufMessageField || protobufMessage(type) !== undefined) {
		return 'struct';
	}
	if (type === `${protobufMessageField}[]`) {
		return 'struct[]';
	}

	// msgpack, raw bytes, etc.
	return 'unsupported';
}

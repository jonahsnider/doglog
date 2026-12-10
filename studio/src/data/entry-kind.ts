// Apart from `@/data/samples` so agent command schemas can use it in Node, see `@/agent`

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

/** What widgets read from an entry to pick its roles, without its values, see `Entry` in `@/data/data-store` */
export type EntryInfo = {
	/** Full name, ex. `/Robot/Arm/Angle` */
	readonly name: string;
	/** Type string from the source, ex. `double` or `struct:Pose2d` */
	readonly type: string;
	readonly kind: EntryKind;
	readonly metadata: Readonly<Record<string, unknown>>;
};

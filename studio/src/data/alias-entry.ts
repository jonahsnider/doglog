import type { Entry } from './data-store';

/** Keep the requested name but read live metadata and history directly from the original entry. */
export class AliasEntry implements Entry {
	readonly name: string;
	readonly original: Entry;
	constructor(name: string, original: Entry) {
		this.name = name;
		this.original = original;
	}
	get type() {
		return this.original.type;
	}
	get kind() {
		return this.original.kind;
	}
	get metadata() {
		return this.original.metadata;
	}
	get samples() {
		return this.original.samples;
	}
}

export function originalEntry(entry: Entry | undefined) {
	return entry instanceof AliasEntry ? entry.original : entry;
}

import type { EntryInfo } from '@doglog/dashboards/data/entry-kind';
import { AliasEntry } from '@/data/alias-entry';
import { ComputedEntry } from '@/data/computed-entry';
import { FieldEntry } from '@/data/field-entry';
import { ProcessorEntry } from '@/data/processor-entry';

/** Derived entries can share a topic's metadata or tuning prefix without being writable topics. */
export function isTopic(entry: EntryInfo) {
	return !(
		entry instanceof FieldEntry ||
		entry instanceof ComputedEntry ||
		entry instanceof AliasEntry ||
		entry instanceof ProcessorEntry
	);
}

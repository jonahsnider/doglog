import { AliasEntry, originalEntry } from '@/data/alias-entry';
import type { Entry } from '@/data/data-store';
import { findEntry } from '@/data/samples';

type Rule = [string, readonly string[]];

function under(name: string, root: string) {
	return name === root || name.startsWith(`${root}/`);
}

/** Resolve upstream folders first. Leave out cycles, including ones formed across extensions. */
export function orderAliases(rules: readonly Rule[]): Rule[] {
	const pending = new Map<string, Rule>();
	for (const rule of rules) {
		if (!pending.has(rule[0])) {
			pending.set(rule[0], rule);
		}
	}
	const ordered: Rule[] = [];
	while (pending.size > 0) {
		const count = pending.size;
		for (const [name, rule] of pending) {
			if (rule[1].some((input) => [...pending.keys()].some((other) => under(input, other) || under(other, input)))) {
				continue;
			}
			ordered.push(rule);
			pending.delete(name);
		}
		if (pending.size === count) {
			break;
		}
	}
	return ordered;
}

/** Run processors between batches when a preferred candidate depends on another alias. */
export function aliasBatches(aliases: readonly Rule[], outputs: Rule[]) {
	if (aliases.length === 0) {
		return [];
	}
	if (outputs.length === 0) {
		return [aliases];
	}
	const batches: Rule[][] = [];
	const producers = new Set(outputs);
	let batch: Rule[] | undefined;
	for (const rule of orderAliases([...aliases, ...outputs])) {
		if (producers.has(rule)) {
			batch = undefined;
		} else {
			if (!batch) {
				batch = [];
				batches.push(batch);
			}
			batch.push(rule);
		}
	}
	return batches;
}

/** Expand one candidate subtree per rule, reusing alias objects so unchanged bindings and processors stay connected. */
export function addAliases(entries: Map<string, Entry>, previous: ReadonlyMap<string, Entry>, rules: readonly Rule[]) {
	if (rules.length === 0) {
		return;
	}
	const roots = new Map<string, string>();
	const index = (name: string) => {
		for (let path = name; path.startsWith('/') && !roots.has(path); path = path.slice(0, path.lastIndexOf('/'))) {
			roots.set(path, path);
		}
	};
	for (const name of entries.keys()) {
		index(name);
	}
	for (const [alias, candidates] of rules) {
		let root: string | undefined;
		for (const candidate of candidates) {
			root = findEntry(roots, candidate);
			if (root !== undefined) {
				break;
			}
		}
		if (root === undefined) {
			continue;
		}
		// Snapshot the subtree before adding names to the same map.
		const subtree = [...entries].filter(([name]) => under(name, root));
		for (const [name, entry] of subtree) {
			const path = alias + name.slice(root.length);
			if (findEntry(entries, path)) {
				continue;
			}
			const old = previous.get(path);
			const original = originalEntry(entry)!;
			entries.set(path, old instanceof AliasEntry && old.original === original ? old : new AliasEntry(path, original));
			index(path);
		}
	}
}

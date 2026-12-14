import type { DeviceRow } from './devices';
// Writes the Robot editor's changes into a project's config text in place, keeping the comments and formatting of
// everything it didn't change. Values it writes are formatted like Prettier formats JSON, so short ones fit on a line.
import { applyEdits, type FormattingOptions, findNodeAtLocation, type JSONPath, modify, parseTree } from 'jsonc-parser';
import type { Plugin } from 'prettier';
import type * as PrettierStandalone from 'prettier/standalone';
import type { RobotJson } from '@doglog/dashboards/three/project-schema';

/** A robot being edited, by a key that stays the same while it's edited, ex. when it's renamed */
export type DraftRobot = {
	readonly key: string;
	readonly json: RobotJson;
	readonly rows?: readonly DeviceRow[] | undefined;
};

/** The file a project's config is in */
export type ConfigFile = 'doglog.jsonc' | 'doglog.json';

/**
 * The config's file and how it's formatted, and the paths of the objects and arrays written into it, to be formatted
 * after
 */
type Context = { readonly file: ConfigFile; readonly formatting: FormattingOptions; readonly written: JSONPath[] };

function formattingOf(text: string): FormattingOptions {
	const indent = /^([ \t]+)\S/mu.exec(text)?.[1] ?? '\t';
	return {
		insertSpaces: !indent.startsWith('\t'),
		tabSize: indent.startsWith('\t') ? 1 : indent.length,
		eol: text.includes('\r\n') ? '\r\n' : '\n',
	};
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The index of the one item `after` doesn't have, when it's `before` without one item */
function removedIndex(before: readonly unknown[], after: readonly unknown[]): number | undefined {
	if (before.length !== after.length + 1) {
		return undefined;
	}
	const index = after.findIndex((item, at) => !same(item, before[at]));
	const removed = index === -1 ? after.length : index;
	return after.slice(removed).every((item, at) => same(item, before[removed + at + 1])) ? removed : undefined;
}

/**
 * Remove an array's item, or an object's property, with its comma, and its lines when it's on lines of its own, without
 * formatting the items after it like `modify()` does
 */
function removeItem(text: string, path: JSONPath, index: number): string {
	const items = findNodeAtLocation(parseTree(text)!, path)!.children!;
	const item = items[index]!;
	const lineStart = text.lastIndexOf('\n', item.offset - 1) + 1;
	let start = /^\s*$/u.test(text.slice(lineStart, item.offset)) ? lineStart : item.offset;
	let end = item.offset + item.length;
	const comma = /^\s*,[ \t]*/u.exec(text.slice(end));
	if (comma === null && index > 0) {
		// The last item, its comma is after the item before it
		const previous = items[index - 1]!;
		start = Math.min(start, text.indexOf(',', previous.offset + previous.length));
	}
	end += comma?.[0].length ?? 0;
	// Along with a comment after it on its line
	const rest = /^[ \t]*(?:\/\/[^\n]*)?\r?\n/u.exec(text.slice(end));
	if (rest !== null && start === lineStart) {
		end += rest[0].length;
	}
	return text.slice(0, start) + text.slice(end);
}

/**
 * Add an item at the end of an array, or a property at the end of an object when `key` is given, indented like its
 * last item, without formatting the items before it like `modify()` does. A comment after the last item stays with it.
 */
function appendItem(
	text: string,
	path: JSONPath,
	value: unknown,
	{ formatting, written }: Context,
	key?: string,
): string {
	const items = findNodeAtLocation(parseTree(text)!, path)?.children ?? [];
	const last = items.at(-1);
	const lineStart = last === undefined ? 0 : text.lastIndexOf('\n', last.offset - 1) + 1;
	const indent = last === undefined ? undefined : /^[ \t]*$/u.exec(text.slice(lineStart, last.offset))?.[0];
	const at = [...path, key ?? items.length];
	if (typeof value === 'object' && value !== null) {
		written.push(at);
	}
	if (last === undefined || indent === undefined) {
		const added = applyEdits(
			text,
			modify(text, at, value, { formattingOptions: formatting, isArrayInsertion: key === undefined }),
		);
		// `modify()` writes the value expanded, which Prettier would keep, so it's written compactly to be formatted
		const node = findNodeAtLocation(parseTree(added)!, at)!;
		return added.slice(0, node.offset) + JSON.stringify(value) + added.slice(node.offset + node.length);
	}
	const json = `${key === undefined ? '' : `${JSON.stringify(key)}: `}${JSON.stringify(value)}`;
	const end = last.offset + last.length;
	const comma = /^[ \t]*,/u.exec(text.slice(end));
	const afterComma = end + (comma?.[0].length ?? 0);
	const lineEnd = afterComma + (/^[ \t]*(?:\/\/[^\n]*)?/u.exec(text.slice(afterComma))?.[0].length ?? 0);
	const added = `${formatting.eol}${indent}${json}${comma === null ? '' : ','}`;
	return comma === null
		? `${text.slice(0, end)},${text.slice(end, lineEnd)}${added}${text.slice(lineEnd)}`
		: `${text.slice(0, lineEnd)}${added}${text.slice(lineEnd)}`;
}

/** The index of an object's property in the text */
function propertyIndex(text: string, path: JSONPath, key: string): number {
	return findNodeAtLocation(parseTree(text)!, path)!.children!.findIndex(({ children }) => children![0]!.value === key);
}

/** The keys of an object that have values */
const keysOf = (record: Record<string, unknown>) => Object.keys(record).filter((key) => record[key] !== undefined);

/**
 * Edit an object's properties from `before` to `after`. When one key is replaced by another, it's renamed in place,
 * keeping its place and comments, ex. a renamed part.
 */
function editRecord(
	text: string,
	path: JSONPath,
	before: Record<string, unknown>,
	after: Record<string, unknown>,
	context: Context,
): string {
	const beforeKeys = new Set(keysOf(before));
	const afterKeys = new Set(keysOf(after));
	const removed = [...beforeKeys].filter((key) => !afterKeys.has(key));
	const added = new Set([...afterKeys].filter((key) => !beforeKeys.has(key)));
	const [to] = added;
	const [from] = removed;
	if (removed.length === 1 && added.size === 1 && from !== undefined && to !== undefined) {
		const name = findNodeAtLocation(parseTree(text)!, [...path, from])!.parent!.children![0]!;
		const renamed = text.slice(0, name.offset) + JSON.stringify(to) + text.slice(name.offset + name.length);
		return editRecord(
			renamed,
			path,
			Object.fromEntries(Object.entries(before).map(([key, value]) => [key === from ? to : key, value])),
			after,
			context,
		);
	}
	let current = text;
	for (const key of removed) {
		current = removeItem(current, path, propertyIndex(current, path, key));
	}
	for (const key of afterKeys) {
		current = added.has(key)
			? appendItem(current, path, after[key], context, key)
			: edit(current, [...path, key], before[key], after[key], context);
	}
	return current;
}

/** Edit the text from `before` to `after` at `path`, changing only the values that differ */
function edit(text: string, path: JSONPath, before: unknown, after: unknown, context: Context): string {
	if (same(before, after)) {
		return text;
	}
	if (isRecord(before) && isRecord(after)) {
		return editRecord(text, path, before, after, context);
	}
	if (Array.isArray(before) && Array.isArray(after)) {
		const removed = removedIndex(before, after);
		if (removed !== undefined) {
			return removeItem(text, path, removed);
		}
		if (after.length >= before.length) {
			let current = text;
			for (const [index, item] of after.entries()) {
				current =
					index < before.length
						? edit(current, [...path, index], before[index], item, context)
						: appendItem(current, path, item, context);
			}
			return current;
		}
	}
	if (typeof after === 'object' && after !== null) {
		context.written.push(path);
	}
	// Without formatting options, it's written compactly, to be formatted after
	return applyEdits(text, modify(text, path, after, {}));
}

type Prettier = [typeof PrettierStandalone, ...Plugin[]];

let prettier: Promise<Prettier> | undefined;

/** Load Prettier, which is only needed to save, so it's loaded once the editor opens */
export function loadPrettier(): Promise<Prettier> {
	prettier ??= Promise.all([
		import('prettier/standalone'),
		import('prettier/plugins/babel'),
		import('prettier/plugins/estree'),
	]);
	return prettier;
}

/** Format the values at `paths` like Prettier formats JSON, leaving the rest of the text as it is */
async function formatValues(text: string, { file, formatting, written }: Context): Promise<string> {
	const [{ format }, ...plugins] = await loadPrettier();
	let current = text;
	for (const path of written) {
		const node = findNodeAtLocation(parseTree(current)!, path)!;
		// oxlint-disable-next-line no-await-in-loop -- Each value is found in the text the last one was formatted into
		current = await format(current, {
			// Plain JSON can't have trailing commas
			parser: file === 'doglog.jsonc' ? 'jsonc' : 'json',
			plugins,
			printWidth: 120,
			useTabs: formatting.insertSpaces !== true,
			tabWidth: formatting.insertSpaces === true ? formatting.tabSize : 2,
			trailingComma: 'all',
			endOfLine: 'auto',
			rangeStart: node.offset,
			rangeEnd: node.offset + node.length,
		});
	}
	return current;
}

/**
 * A config's text with `robots` edited from `original`, the robots in the text, to `draft`: robots that aren't in the
 * draft deleted, changed values replaced, and new robots added at the end. What it writes has trailing commas in a
 * `doglog.jsonc`, but not a `doglog.json`, since plain JSON can't have them.
 */
export function editConfig(
	text: string,
	original: readonly DraftRobot[],
	draft: readonly DraftRobot[],
	file: ConfigFile,
): Promise<string> {
	const context: Context = { file, formatting: formattingOf(text), written: [] };
	const kept = new Set(draft.map(({ key }) => key));
	let current = text;
	// From the last, so the robots before each one keep their index
	for (let index = original.length - 1; index >= 0; index--) {
		if (!kept.has(original[index]!.key)) {
			current = removeItem(current, ['robots'], index);
		}
	}
	const left = original.filter(({ key }) => kept.has(key));
	const indexes = new Map(left.map(({ key }, index) => [key, index]));
	for (const { key, json } of draft) {
		const index = indexes.get(key);
		if (index === undefined) {
			current = appendItem(current, ['robots'], json, context);
		} else {
			current = edit(current, ['robots', index], left[index]!.json, json, context);
		}
	}
	return formatValues(current, context);
}

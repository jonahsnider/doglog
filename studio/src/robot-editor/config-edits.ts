// Writes the Robot editor's changes into a project's config text in place, keeping the comments and formatting of
// everything it didn't change
import { applyEdits, type FormattingOptions, findNodeAtLocation, type JSONPath, modify, parseTree } from 'jsonc-parser';
import type { RobotJson } from '@/three/project-schema';

/** A robot being edited, by a key that stays the same while it's edited, ex. when it's renamed */
export type DraftRobot = { readonly key: string; readonly json: RobotJson };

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
 * Remove an array's item with its comma, and its lines when it's on lines of its own, without formatting the items
 * after it like `modify()` does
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
 * Add an item at the end of an array, indented like its last item, without formatting the items before it like
 * `modify()` does. A comment after the last item stays with it.
 */
function appendItem(text: string, path: JSONPath, value: unknown, formatting: FormattingOptions): string {
	const items = findNodeAtLocation(parseTree(text)!, path)?.children ?? [];
	const last = items.at(-1);
	const lineStart = last === undefined ? 0 : text.lastIndexOf('\n', last.offset - 1) + 1;
	const indent = last === undefined ? undefined : /^[ \t]*$/u.exec(text.slice(lineStart, last.offset))?.[0];
	if (last === undefined || indent === undefined) {
		return applyEdits(
			text,
			modify(text, [...path, items.length], value, { formattingOptions: formatting, isArrayInsertion: true }),
		);
	}
	const unit = formatting.insertSpaces === true ? ' '.repeat(formatting.tabSize ?? 2) : '\t';
	const json = JSON.stringify(value, undefined, unit).replaceAll('\n', `${formatting.eol}${indent}`);
	const end = last.offset + last.length;
	const comma = /^[ \t]*,/u.exec(text.slice(end));
	const afterComma = end + (comma?.[0].length ?? 0);
	const lineEnd = afterComma + (/^[ \t]*(?:\/\/[^\n]*)?/u.exec(text.slice(afterComma))?.[0].length ?? 0);
	const added = `${formatting.eol}${indent}${json}${comma === null ? '' : ','}`;
	return comma === null
		? `${text.slice(0, end)},${text.slice(end, lineEnd)}${added}${text.slice(lineEnd)}`
		: `${text.slice(0, lineEnd)}${added}${text.slice(lineEnd)}`;
}

/** Edit the text from `before` to `after` at `path`, changing only the values that differ */
function edit(text: string, path: JSONPath, before: unknown, after: unknown, formatting: FormattingOptions): string {
	const change = (current: string, at: JSONPath, value: unknown) =>
		applyEdits(current, modify(current, at, value, { formattingOptions: formatting }));
	if (same(before, after)) {
		return text;
	}
	if (isRecord(before) && isRecord(after)) {
		let current = text;
		for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
			current = edit(current, [...path, key], before[key], after[key], formatting);
		}
		return current;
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
						? edit(current, [...path, index], before[index], item, formatting)
						: appendItem(current, path, item, formatting);
			}
			return current;
		}
	}
	return change(text, path, after);
}

/**
 * A config's text with `robots` edited from `original`, the robots in the text, to `draft`: robots that aren't in the
 * draft deleted, changed values replaced, and new robots added at the end
 */
export function editConfig(text: string, original: readonly DraftRobot[], draft: readonly DraftRobot[]): string {
	const formatting = formattingOf(text);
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
			current = appendItem(current, ['robots'], json, formatting);
		} else {
			current = edit(current, ['robots', index], left[index]!.json, json, formatting);
		}
	}
	return current;
}

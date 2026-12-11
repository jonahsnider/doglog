import { createAtom } from '@tanstack/store';

export type StringChooser = { path: string; options: string[]; value: string | undefined };

export const stringChoosers = createAtom<readonly StringChooser[]>([]);

// The server can announce the options before the table's type.
const fields = new Map<string, unknown>();

export function clearStringChoosers(): void {
	fields.clear();
	stringChoosers.set([]);
}

export function updateStringChoosers(topic: string, value: unknown): void {
	if (!/\/(?:\.type|options|active|default)$/u.test(topic) || fields.get(topic) === value) {
		return;
	}
	if (value === undefined) {
		fields.delete(topic);
	} else {
		fields.set(topic, value);
	}

	const path = topic.slice(0, topic.lastIndexOf('/'));
	const options = fields.get(`${path}/options`);
	const others = stringChoosers.get().filter((chooser) => chooser.path !== path);
	if (
		fields.get(`${path}/.type`) !== 'String Chooser' ||
		!Array.isArray(options) ||
		options.length === 0 ||
		!options.every((option) => typeof option === 'string')
	) {
		if (others.length !== stringChoosers.get().length) {
			stringChoosers.set(others);
		}
		return;
	}
	const active = fields.get(`${path}/active`);
	const selected =
		options.find((option) => option === active) ?? options.find((option) => option === fields.get(`${path}/default`));
	stringChoosers.set(
		[...others, { path, options: [...new Set(options)], value: selected }].toSorted((a, b) =>
			a.path.localeCompare(b.path),
		),
	);
}

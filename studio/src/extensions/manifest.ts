import { unzipSync } from 'fflate';
import { lt, prerelease, valid } from 'semver';
import * as z from 'zod';

const id = z
	.string()
	.regex(/^[a-zA-Z0-9][\w.-]*$/u)
	.refine((value) => !Object.hasOwn(Object.prototype, value));
const name = z.string().trim().min(1);
const path = z.string().regex(/^(?:\.\/)?(?:[\w@+ -][\w@+. -]*\/)*[\w@+ -][\w@+. -]*$/u);
const binding = z.strictObject({ name, type: name, default: name.optional(), multiple: z.boolean().optional() });
export const optionColor = z.string().regex(/^#[\da-f]{6}$/iu);
const option = z
	.discriminatedUnion('type', [
		z.strictObject({ name, type: z.literal('string'), default: z.string().optional() }),
		z.strictObject({
			name,
			type: z.literal('color'),
			default: optionColor.optional(),
		}),
		z.strictObject({ name, type: z.literal('boolean'), default: z.boolean().optional() }),
		z.strictObject({
			name,
			type: z.literal('number'),
			min: z.number().optional(),
			max: z.number().optional(),
			default: z.number().optional(),
		}),
		z.strictObject({ name, type: z.literal('select'), choices: z.array(name).min(1), default: name.optional() }),
	])
	.refine((value) => {
		if (value.type === 'select') {
			return (
				new Set(value.choices).size === value.choices.length &&
				(value.default === undefined || value.choices.includes(value.default))
			);
		}
		if (value.type !== 'number') {
			return true;
		}
		const min = value.min ?? -Infinity;
		const max = value.max ?? Infinity;
		return min <= max && (value.default === undefined || (value.default >= min && value.default <= max));
	}, 'Check the bounds and default value.');
const widget = z.strictObject({
	id,
	name,
	description: name.optional(),
	entry: path.regex(/\.html?$/iu),
	icon: path.optional(),
	bindings: z.record(id, binding).optional(),
	options: z
		.record(
			id.refine((value) => value !== 'extensionState'),
			option,
		)
		.optional(),
});
const logParser = z.strictObject({
	id,
	name,
	extensions: z.array(z.string().regex(/^(?:\.[\w+-]+)+$/u)).min(1),
	entrypoint: path.regex(/\.m?js$/iu),
});
export const manifestSchema = z
	.strictObject({
		$schema: z.string().optional(),
		id,
		name,
		version: z
			.string()
			.regex(/^\d+\.\d+\.\d+/u)
			.refine((value) => valid(value) !== null),
		studioVersion: z
			.string()
			.regex(/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u)
			.refine((value) => valid(value) !== null),
		widgets: z.array(widget).default([]),
		logParsers: z.array(logParser).optional(),
	})
	.refine(
		({ widgets, logParsers }) => widgets.length > 0 || (logParsers?.length ?? 0) > 0,
		'Add at least one widget or log parser.',
	)
	.refine(({ widgets, logParsers }) => {
		const contributions = [...widgets, ...(logParsers ?? [])];
		return new Set(contributions.map((item) => item.id)).size === contributions.length;
	}, 'Widget and log parser IDs must be unique within the extension.');
export type ExtensionLogParser = z.infer<typeof logParser>;
export type ExtensionManifest = z.infer<typeof manifestSchema>;
export type ExtensionWidget = z.infer<typeof widget>;

export function compatibilityError(target: string, current = STUDIO_VERSION, desktop = STUDIO_DESKTOP) {
	if (desktop && prerelease(current)) {
		return undefined;
	}
	if (lt(current, target)) {
		return `Update Studio to ${target} or later to run this extension.`;
	}
	if (lt(target, '2026.7.0')) {
		return 'Update the extension to a version built for Studio 2026.7.0 or later.';
	}
	return undefined;
}

export function developmentUrl(input: string) {
	const url = new URL(input);
	if (
		url.username ||
		url.password ||
		!(
			url.protocol === 'https:' ||
			(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
		)
	) {
		throw new Error('Use HTTPS or a localhost address.');
	}
	return url;
}

export function unpackExtension(bytes: Uint8Array) {
	const names = new Set<string>();
	let size = 0;
	const files = unzipSync(bytes, {
		filter(file) {
			const { name: filename, originalSize } = file;
			if (
				names.has(filename) ||
				filename.startsWith('/') ||
				/[\\%?#:]/u.test(filename) ||
				filename.includes('\0') ||
				filename
					.replace(/\/$/u, '')
					.split('/')
					.some((part) => !part || part === '.' || part === '..' || part === '__proto__')
			) {
				throw new Error(`Invalid or duplicate extension path "${filename}".`);
			}
			names.add(filename);
			size += Math.max(file.size, originalSize);
			if (names.size > 4096 || size > 128 * 1024 * 1024) {
				throw new Error('Extensions can contain up to 4,096 files and 128 MB of uncompressed data.');
			}
			return !filename.endsWith('/');
		},
	});
	if (!files['manifest.json']) {
		throw new Error('Place manifest.json at the root of the extension.');
	}
	const manifest = manifestSchema.parse(JSON.parse(new TextDecoder().decode(files['manifest.json'])));
	const references = [
		...manifest.widgets.flatMap((item) => [item.entry, item.icon]),
		...(manifest.logParsers ?? []).map((item) => item.entrypoint),
	];
	for (const file of references) {
		if (file !== undefined && !Object.hasOwn(files, file.replace(/^\.\//u, ''))) {
			throw new Error(`The extension is missing "${file}".`);
		}
	}
	return { manifest, files };
}

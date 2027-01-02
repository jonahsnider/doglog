import { orderAliases } from './alias-order.ts';
import { unzipSync } from 'fflate';
import { lt, prerelease, valid } from 'semver';
import * as z from 'zod';
import type { FieldDefinition } from '../../../packages/extension-sdk/src/protocol';

const id = z
	.string()
	.regex(/^[a-zA-Z0-9][\w.-]*$/u)
	.refine((value) => !Object.hasOwn(Object.prototype, value));
const name = z.string().trim().min(1);
export const assetPath = z.string().regex(/^(?:\.\/)?(?:[\w@+ -][\w@+. -]*\/)*[\w@+ -][\w@+. -]*$/u);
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
	entry: assetPath.regex(/\.html?$/iu),
	icon: assetPath.optional(),
	bindings: z.record(id, binding).optional(),
	options: z
		.record(
			id.refine((value) => value !== 'extensionState'),
			option,
		)
		.optional(),
	pageOnly: z.boolean().optional(),
});
const page = z.strictObject({
	id,
	name,
	// A Lucide icon name
	icon: z
		.string()
		.regex(/^[a-z\d]+(?:-[a-z\d]+)*$/u)
		.optional(),
	widget: id,
	timeline: z.boolean().optional(),
});
export type ExtensionPage = z.infer<typeof page>;
const logParser = z.strictObject({
	id,
	name,
	extensions: z.array(z.string().regex(/^(?:\.[\w+-]+)+$/u)).min(1),
	entrypoint: assetPath.regex(/\.m?js$/iu),
});
const meters = z.number().positive();
const field = z.strictObject({
	id,
	name,
	length: meters,
	width: meters,
	image: assetPath.regex(/\.(?:svg|png|jpe?g|webp)$/iu).optional(),
	model: assetPath.regex(/\.glb$/iu).optional(),
	aprilTagFamily: z.enum(['tag16h5', 'tag36h11']).optional(),
	driverStations: z.tuple([z.number(), z.number(), z.number()]).optional(),
	mirrored: z.boolean().optional(),
}) satisfies z.ZodType<FieldDefinition>;
const groupNames = z
	.array(name)
	.min(1)
	.refine((groups) => new Set(groups).size === groups.length)
	.optional();
const processor = z
	.strictObject({
		id,
		name,
		entrypoint: assetPath.regex(/\.m?js$/iu),
		inputs: z
			.array(name)
			.min(1)
			.refine((inputs) => new Set(inputs).size === inputs.length),
		outputs: z.record(name, z.enum(['double', 'boolean', 'string', 'double[]', 'boolean[]', 'string[]'])).optional(),
		annotationGroups: groupNames,
		fieldOverlays: groupNames,
	})
	.refine(
		(item) =>
			Object.keys(item.outputs ?? {}).length > 0 ||
			item.annotationGroups !== undefined ||
			item.fieldOverlays !== undefined,
	);
export type ExtensionProcessor = z.infer<typeof processor>;
const intentName = z.union([
	z.enum(['open', 'visualize', 'export']),
	z.string().regex(/^[a-zA-Z0-9][\w.-]*\/[a-zA-Z0-9][\w.-]*$/u),
]);
const intent = z.discriminatedUnion('resource', [
	z.strictObject({
		intent: intentName,
		resource: z.literal('entry'),
		// Source types or decoded kinds, like a binding's type
		types: z.array(name).min(1).optional(),
		// Entry name, where `*` stands for any characters
		name: name.optional(),
	}),
	z.strictObject({ intent: intentName, resource: z.enum(['source', 'dashboard', 'pane', 'page']) }),
]);
export type ExtensionIntent = z.infer<typeof intent>;
export const commandVariations = z
	.array(z.strictObject({ id, name, description: name.optional() }))
	.refine(
		(items) => new Set(items.map((item) => item.id)).size === items.length,
		'Variation IDs must be unique within a command.',
	);
const command = z
	.strictObject({
		id,
		name,
		description: name.optional(),
		entrypoint: assetPath.regex(/\.m?js$/iu),
		variations: z
			.union([commandVariations.min(1, 'Add at least one variation.'), assetPath.regex(/\.m?js$/iu)])
			.optional(),
		contexts: z.array(z.enum(['palette', 'entry', 'widget', 'timeline'])).optional(),
		shortcut: name.optional(),
		mcp: z.boolean().optional(),
		// Whether other extensions can find and run it
		public: z.boolean().optional(),
		intents: z.array(intent).min(1).optional(),
	})
	.refine(
		(item) => item.contexts?.length !== 0 || item.mcp === true || item.public === true || item.intents !== undefined,
		'Choose a command context, declare an intent, make the command public or enable MCP.',
	);
export type ExtensionCommand = z.infer<typeof command>;
const entryPath = z.string().regex(/^(\/[^/]+)+$/u);
const aliases = z
	.record(entryPath, z.array(entryPath).min(1))
	.refine(
		(rules) =>
			Object.keys(rules).length > 0 && orderAliases(Object.entries(rules)).length === Object.keys(rules).length,
		'Provide at least one alias and avoid circular references.',
	);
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
		pages: z.array(page).optional(),
		aliases: aliases.optional(),
		logParsers: z.array(logParser).optional(),
		processors: z.array(processor).optional(),
		commands: z.array(command).optional(),
		fields: z.array(field).optional(),
		background: z.strictObject({ entrypoint: assetPath.regex(/\.m?js$/iu) }).optional(),
	})
	.refine(
		({ widgets, logParsers, processors, commands, fields, background, aliases: rules }) =>
			rules !== undefined ||
			background !== undefined ||
			widgets.length > 0 ||
			(logParsers?.length ?? 0) > 0 ||
			(processors?.length ?? 0) > 0 ||
			(commands?.length ?? 0) > 0 ||
			(fields?.length ?? 0) > 0,
		'Add at least one widget, alias, background worker, command, field, processor or log parser.',
	)
	.refine(({ widgets, pages, logParsers, processors, commands, fields }) => {
		const contributions = [
			...widgets,
			...(pages ?? []),
			...(logParsers ?? []),
			...(processors ?? []),
			...(commands ?? []),
			...(fields ?? []),
		];
		return new Set(contributions.map((item) => item.id)).size === contributions.length;
	}, 'Contribution IDs must be unique within the extension.')
	.refine(
		({ widgets, pages }) => pages?.every((item) => widgets.some((other) => other.id === item.widget)) ?? true,
		'Set the widget of each page to the ID of a widget in this extension.',
	)
	.refine(
		({ widgets, pages }) =>
			widgets.every((item) => item.pageOnly !== true || pages?.some((other) => other.widget === item.id) === true),
		'Add a page for each page-only widget.',
	);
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
		manifest.background?.entrypoint,
		...manifest.widgets.flatMap((item) => [item.entry, item.icon]),
		...(manifest.logParsers ?? []).map((item) => item.entrypoint),
		...(manifest.processors ?? []).map((item) => item.entrypoint),
		...(manifest.commands ?? []).flatMap((item) => [
			item.entrypoint,
			typeof item.variations === 'string' ? item.variations : undefined,
		]),
		...(manifest.fields ?? []).flatMap((item) => [item.image, item.model]),
	];
	for (const file of references) {
		if (file !== undefined && !Object.hasOwn(files, file.replace(/^\.\//u, ''))) {
			throw new Error(`The extension is missing "${file}".`);
		}
	}
	return { manifest, files };
}

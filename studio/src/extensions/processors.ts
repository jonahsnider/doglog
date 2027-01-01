import * as z from 'zod';
import { AliasEntry, originalEntry } from '@/data/alias-entry';
import { addAliases, aliasBatches } from './aliases';
import { orderAliases } from './alias-order';
import { ComputedEntry } from '@/data/computed-entry';
import type { DataSet } from '@/data/data-set';
import { getVisibleEntries, subscribeData, subscribeVisibleEntries, type Entry } from '@/data/data-store';
import { ProcessorEntry } from '@/data/processor-entry';
import { findEntry } from '@/data/samples';
import { annotationKey, createAnnotations, hiddenAnnotationGroups, timelineAnnotation } from '@/timeline/annotations';
import type { TimelineAnnotation } from '../../../packages/extension-sdk/src/protocol';
import { activeFieldOverlays, fieldOverlayKey, createProcessorOverlays, fieldShape } from './field-overlays';
import { reportDiagnostic } from './diagnostics';
import { bundle, reply } from './log-parsers';
import { getExtensions, watchExtensions, type Extension } from './manager';
import type { ExtensionProcessor } from './manifest';
import { createRun, type ProcessorHost } from './processor-run';

type Candidate = { extension: Extension; processor: ExtensionProcessor };
type Runs = Map<ExtensionProcessor, ReturnType<typeof createRun>>;
const overlays = z.array(z.object({ name: z.string(), time: z.number(), shapes: z.array(fieldShape) }));
const annotations = z.array(z.object({ group: z.string(), annotation: timelineAnnotation }));

function processorHost(data: DataSet, { extension, processor }: Candidate): ProcessorHost {
	const owner = createAnnotations(extension.manifest);
	const fields = createProcessorOverlays(extension);
	const frames = new Map<string, z.infer<typeof overlays>>();
	const groups = new Map<string, TimelineAnnotation[]>();
	function reset() {
		for (const name of processor.fieldOverlays ?? []) {
			frames.set(name, []);
			fields.set(data, name, [], 0);
		}
		for (const group of processor.annotationGroups ?? []) {
			groups.set(group, []);
			owner.set(data, group, [], 0);
		}
	}
	reset();
	return {
		async start(signal) {
			const { startProcessorSandbox } = await import('./parser-sandbox');
			const timeout = () => AbortSignal.any([signal, AbortSignal.timeout(15000)]);
			const bytes = await bundle({ extension, parser: processor }, timeout());
			const port = await startProcessorSandbox(bytes, signal);
			const ready = await reply(port, timeout());
			if (ready['kind'] !== 'ready') {
				throw new Error('The processor failed to start.');
			}
			return (samples) => {
				port.postMessage(samples);
				return reply(port, timeout());
			};
		},
		error(error) {
			reportDiagnostic(extension.key, processor.id, 'error', `${processor.name}: ${String(error)}`);
		},
		publish(response, origin) {
			const updated = new Set<string>();
			for (const frame of overlays.parse(response['overlays'])) {
				const list = frames.get(frame.name);
				if (!list) {
					throw new Error(`Unknown field overlay "${frame.name}".`);
				}
				list.push(frame);
				updated.add(frame.name);
			}
			for (const name of updated) {
				fields.set(data, name, frames.get(name)!, origin);
			}

			const changed = new Set<string>();
			for (const { group, annotation } of annotations.parse(response['annotations'])) {
				const list = groups.get(group);
				if (!list) {
					throw new Error(`Unknown annotation group "${group}".`);
				}
				list.push(annotation);
				changed.add(group);
			}
			for (const group of changed) {
				owner.set(data, group, groups.get(group)!, origin);
			}
		},
		reset,
		dispose() {
			owner.dispose();
			fields.dispose();
		},
	};
}

// Only resolve inputs against logged data and already resolved processors. Cycles never become runnable.
export function resolveProcessors(
	data: DataSet,
	previous: Runs,
	candidates: Candidate[],
	host = processorHost,
	aliases: ReturnType<typeof orderAliases> = [],
): Runs {
	const next: Runs = new Map();
	const entries = new Map<string, Entry>();
	for (const [name, entry] of data.entries) {
		if (!(entry instanceof ProcessorEntry) && !(entry instanceof AliasEntry)) {
			entries.set(name, entry);
		}
	}
	const pending = new Set(candidates);
	const batches = aliasBatches(
		aliases,
		aliases.length > 0
			? candidates.flatMap(({ processor }) =>
					Object.keys(processor.outputs ?? {})
						.filter((name) => !entries.has(name))
						.map((name): [string, string[]] => [name, processor.inputs]),
				)
			: [],
	);
	let progress = true;
	while (progress) {
		progress = false;
		for (const candidate of pending) {
			const { processor, extension } = candidate;
			const inputs = processor.inputs
				.map((name) => originalEntry(findEntry(entries, name)))
				.filter((entry): entry is Entry => entry !== undefined && !(entry instanceof ComputedEntry));
			if (inputs.length !== processor.inputs.length) {
				continue;
			}
			pending.delete(candidate);
			if (Object.keys(processor.outputs ?? {}).some((name) => entries.has(name))) {
				continue;
			}
			const old = previous.get(processor);
			const run =
				old && inputs.every((entry, i) => old.entries[i] === entry)
					? old
					: createRun(data, processor, inputs, host(data, candidate));
			next.set(processor, run);
			for (const output of run.outputs) {
				entries.set(output.name, output);
			}
			if (
				(processor.annotationGroups ?? []).some(
					(group) => !hiddenAnnotationGroups.get().has(annotationKey(extension.manifest.id, group)),
				) ||
				(processor.fieldOverlays ?? []).some((name) =>
					activeFieldOverlays.get().has(fieldOverlayKey(extension.manifest.id, name)),
				)
			) {
				run.demand();
			}
			progress = true;
		}
		if (!progress && batches.length > 0) {
			addAliases(entries, data.entries, batches.shift()!);
			progress = true;
		}
	}
	for (const [processor, run] of previous) {
		if (next.get(processor) !== run) {
			run.dispose();
		}
	}
	const remove = [...data.entries.values()].filter((entry) => entries.get(entry.name) !== entry);
	const add = [...entries.values()].filter((entry) => data.entries.get(entry.name) !== entry);
	if (remove.length > 0 || add.length > 0) {
		data.setExtensionEntries(remove, add);
	}
	return next;
}

export function startProcessors() {
	const sources = new Map<DataSet, Runs>();
	let candidates: Candidate[] = [];
	let aliases: ReturnType<typeof orderAliases> = [];
	let stopEntries: (() => void) | undefined;
	let stopProcessors: (() => void) | undefined;

	function refresh() {
		const visible = new Set(getVisibleEntries().map(({ data }) => data));
		for (const [data, runs] of sources) {
			if (!visible.has(data)) {
				resolveProcessors(data, runs, []);
				sources.delete(data);
			}
		}
		for (const data of visible) {
			sources.set(data, resolveProcessors(data, sources.get(data) ?? new Map(), candidates, processorHost, aliases));
		}
	}
	function update() {
		for (const runs of sources.values()) {
			for (const run of runs.values()) {
				run.update();
			}
		}
	}
	function configure() {
		const extensions = getExtensions().filter((extension) => extension.active);
		aliases = orderAliases(extensions.flatMap((extension) => Object.entries(extension.manifest.aliases ?? {})));
		candidates = extensions.flatMap((extension) =>
			(extension.manifest.processors ?? []).map((processor) => ({ extension, processor })),
		);
		if (candidates.length > 0) {
			stopProcessors ??= listen();
		} else {
			stopProcessors?.();
			stopProcessors = undefined;
		}
		if (candidates.length > 0 || aliases.length > 0) {
			stopEntries ??= subscribeVisibleEntries(refresh);
			refresh();
		} else {
			stopEntries?.();
			stopEntries = undefined;
			for (const [data, runs] of sources) {
				resolveProcessors(data, runs, []);
			}
			sources.clear();
		}
	}
	function listen() {
		const data = subscribeData(update);
		const annotationChanges = hiddenAnnotationGroups.subscribe(refresh);
		const overlayChanges = activeFieldOverlays.subscribe(refresh);
		return () => {
			data();
			annotationChanges.unsubscribe();
			overlayChanges.unsubscribe();
		};
	}
	watchExtensions(configure);
	configure();
}

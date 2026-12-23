import type { Entry, VisibleEntries } from '@/data/data-store';
import type { WidgetProps } from '@/widgets/widget-type';
import type { Catalog, Configuration, Frame, Source } from '../../../packages/extension-sdk/src/protocol';
import type { ExtensionWidget } from './manifest';

export const micros = 1_000_000;

function entryId(source: string, name: string) {
	return JSON.stringify([source, name]);
}

export function catalogFor(visible: VisibleEntries, sources: readonly Source[]) {
	const entries = new Map<string, Entry>();
	const catalog: Catalog = {
		sources,
		entries: visible.flatMap(({ map }, index) => {
			const source = sources[index]!;
			return Array.from(map.values(), (entry) => {
				const { name, type, kind, metadata } = entry;
				const id = entryId(source.id, name);
				entries.set(id, entry);
				return { id, name, type, kind, metadata, source };
			});
		}),
	};
	return { entries, catalog };
}

export function configuration(props: WidgetProps, widget: ExtensionWidget, sources: readonly Source[]): Configuration {
	const options = Object.fromEntries(
		Object.entries(widget.options ?? {}).map(([id, option]): [string, string | boolean | number] => {
			const value = props.options[id] ?? option.default;
			if (option.type === 'boolean') {
				return [id, String(value) === 'true'];
			}
			if (option.type === 'number') {
				return [id, Number(value ?? Math.min(option.max ?? Infinity, Math.max(option.min ?? -Infinity, 0)))];
			}
			return [
				id,
				String(value ?? (option.type === 'select' ? option.choices[0] : option.type === 'color' ? '#000000' : '')),
			];
		}),
	);
	const bindings = Object.fromEntries(
		Object.entries(widget.bindings ?? {}).map(([name, definition]) => {
			const ids = props.bindings.flatMap(({ role, entry, source }) => {
				const sourceId = source?.id ?? sources[0]?.id;
				return role?.id === name && entry && sourceId !== undefined ? [entryId(sourceId, entry.name)] : [];
			});
			return [name, definition.multiple === true ? ids : ids.slice(0, 1)];
		}),
	);
	return { options, bindings, state: props.options['extensionState'] };
}

type Cursor = { samples: Entry['samples']; rewrites: number; start: number; length: number };
export function historyDelta(entry: Entry, start: number, previous?: Cursor) {
	const { samples } = entry;
	const { length, rewrites } = samples;
	const reset =
		previous?.samples !== samples ||
		previous.rewrites !== rewrites ||
		previous.start !== start ||
		previous.length > length;
	const from = reset ? 0 : previous.length;
	if (!reset && length === from) {
		return undefined;
	}
	const timestamps: number[] = [];
	const values: unknown[] = [];
	for (let i = from; i < length; i++) {
		timestamps.push((samples.timestamps[i]! - start) / micros);
		values.push(read(samples, i));
	}
	return { cursor: { samples, rewrites, start, length }, delta: { reset, timestamps, values } };
}

function read(samples: Entry['samples'], index: number) {
	const value = samples.value(index);
	if (value !== undefined || index < 0 || index >= samples.length) {
		return value;
	}
	const packed = samples.toTransfer();
	if ('structs' in packed) {
		const { bytes, offsets } = packed.structs;
		return bytes.slice(offsets[index], offsets[index + 1]);
	}
	return undefined;
}

export function subscriptions() {
	const values = new Set<string>();
	const histories = new Set<string>();
	const cursors = new Map<string, Cursor>();
	const lastValues = new Map<string, unknown>();
	return {
		watch(id: string, channel: 'value' | 'samples', active: boolean) {
			const set = channel === 'value' ? values : histories;
			if (active) {
				set.add(id);
			} else {
				set.delete(id);
				if (channel === 'samples') {
					cursors.delete(id);
				} else {
					lastValues.delete(id);
				}
			}
		},
		collect(
			frame: Pick<Frame, 'values' | 'histories'>,
			entries: ReadonlyMap<string, Entry>,
			time: number | undefined,
			start: number,
		) {
			for (const id of values) {
				const entry = entries.get(id);
				const samples = entry?.samples;
				const value =
					entry?.embeddedLog ??
					(samples && time !== undefined ? read(samples, samples.indexAtOrBefore(time)) : undefined);
				if (!lastValues.has(id) || !Object.is(lastValues.get(id), value)) {
					frame.values.set(id, value);
					lastValues.set(id, value);
				}
			}
			for (const id of histories) {
				const entry = entries.get(id);
				if (!entry) {
					cursors.delete(id);
					continue;
				}
				const update = historyDelta(entry, start, cursors.get(id));
				if (update) {
					frame.histories.set(id, update.delta);
					cursors.set(id, update.cursor);
				}
			}
		},
	};
}

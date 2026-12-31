import { createAtom } from '@tanstack/store';
import * as z from 'zod';
import type { DataSet } from '@/data/data-set';
import { originalData, type TimeRange } from '@/data/data-store';
import type { TimelineAnnotation } from '../../../packages/extension-sdk/src/protocol';

const micros = 1_000_000;
const seconds = z
	.number()
	.min(-Number.MAX_SAFE_INTEGER / micros)
	.max(Number.MAX_SAFE_INTEGER / micros);
export const timelineAnnotation = z
	.object({
		start: seconds,
		end: seconds.optional(),
		label: z.string().trim().min(1),
		description: z.string().optional(),
		color: z
			.string()
			.regex(/^#[0-9a-f]{6}$/iu)
			.optional(),
	})
	.refine(({ start, end }) => end === undefined || end >= start) satisfies z.ZodType<TimelineAnnotation>;

export function annotationKey(extensionId: string, group: string) {
	return `${extensionId}:${group}`;
}

type AnnotationGroup = {
	owner: symbol;
	data: DataSet;
	key: string;
	group: string;
	extensionName: string;
	origin: number;
	items: readonly TimelineAnnotation[];
};
export const annotationGroups = createAtom<readonly AnnotationGroup[]>([]);
export const hiddenAnnotationGroups = createAtom<ReadonlySet<string>>(new Set<string>());

/** Each producer owns its contributions even when two copies of the same widget share a toggle. */
export function createAnnotations({ id, name }: { id: string; name: string }) {
	const owner = Symbol(id);
	return {
		/** Convert from the aligned origin (µs) to the source clock so markers follow later alignment changes. */
		set(data: DataSet, group: string, items: readonly TimelineAnnotation[], origin: number) {
			const key = annotationKey(id, group);
			const next = { owner, data, key, group, extensionName: name, items, origin: origin - data.offset };
			annotationGroups.set((groups) => {
				const index = groups.findIndex((item) => item.owner === owner && item.data === data && item.key === key);
				return index < 0 ? [...groups, next] : groups.with(index, next);
			});
		},
		dispose(keep?: ReadonlySet<DataSet | undefined>) {
			const groups = annotationGroups.get();
			const next = groups.filter((item) => item.owner !== owner || keep?.has(item.data) === true);
			if (next.length !== groups.length) {
				annotationGroups.set(next);
			}
		},
	};
}

export type AnnotationSpan = TimelineAnnotation & TimeRange & { id: number; source: string | undefined };

export function annotationSpans(
	groups: readonly AnnotationGroup[],
	hidden: ReadonlySet<string>,
	sources: ReadonlyMap<DataSet | undefined, string>,
	range: TimeRange,
) {
	const spans: AnnotationSpan[] = [];
	for (const { key, data, origin, items } of groups) {
		const owner = originalData(data);
		if (hidden.has(key) || !sources.has(owner)) {
			continue;
		}
		const offset = origin + data.offset;
		const source = sources.size > 1 ? sources.get(owner) : undefined;
		for (const item of items) {
			const start = offset + Math.round(item.start * micros);
			const end = offset + Math.round((item.end ?? item.start) * micros);
			if (start <= range.end && end >= range.start) {
				spans.push({
					...item,
					id: spans.length,
					source,
					start: Math.max(start, range.start),
					end: Math.min(end, range.end),
				});
			}
		}
	}
	return spans;
}

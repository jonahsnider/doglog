import { useSelector } from '@tanstack/react-store';
import { sourceData, sourcesStore, visibleSources, sourceName } from '@/data/source-store';
import { annotationGroups, hiddenAnnotationGroups, annotationSpans, type AnnotationSpan } from '@/timeline/annotations';
import { useVisibleEntries, originalData, type TimeRange } from '@/data/data-store';

const none: readonly AnnotationSpan[] = [];
const noNames: readonly string[] = [];

export function useAnnotations(range: TimeRange): readonly AnnotationSpan[] {
	const groups = useSelector(annotationGroups);
	const hidden = useSelector(hiddenAnnotationGroups);
	const active = groups.some(({ key, items }) => items.length > 0 && !hidden.has(key));
	// Without annotations to show, skip updates to source details and entries. Showing other data sets still renders.
	const sources = useSelector(sourcesStore, (state) => (active ? state : undefined));
	const visible = useVisibleEntries(active ? undefined : noNames);
	if (sources === undefined) {
		return none;
	}
	const names = new Map(visibleSources(sources).map((source) => [sourceData(source), sourceName(source)]));
	const displayed = new Map(visible.map(({ data }) => originalData(data)).map((data) => [data, names.get(data) ?? '']));
	return annotationSpans(groups, hidden, displayed, range);
}

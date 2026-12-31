import { useSelector } from '@tanstack/react-store';
import { sourceData, sourcesStore, visibleSources, sourceName } from '@/data/source-store';
import { annotationGroups, hiddenAnnotationGroups, annotationSpans } from '@/timeline/annotations';
import { useVisibleEntries, originalData, type TimeRange } from '@/data/data-store';
export function useAnnotations(range: TimeRange) {
	const groups = useSelector(annotationGroups);
	const hidden = useSelector(hiddenAnnotationGroups);
	const sources = useSelector(sourcesStore);
	const visible = useVisibleEntries();
	if (groups.length === 0) {
		return [];
	}
	const names = new Map(visibleSources(sources).map((source) => [sourceData(source), sourceName(source)]));
	const displayed = new Map(visible.map(({ data }) => originalData(data)).map((data) => [data, names.get(data) ?? '']));
	return annotationSpans(groups, hidden, displayed, range);
}

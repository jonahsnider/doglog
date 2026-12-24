import type { UnitPreferences } from '@doglog/dashboards/data/unit-preferences';
import { graphSection } from '@doglog/dashboards/widgets/graph/roles';
import { seriesUnits } from './axis-units';
import type { PlotSeries } from './plot';
import { bindingColor, sourceDash } from '@/widgets/series-color';
import type { WidgetBinding } from '@/widgets/widget-type';

/** Keep plots through layout changes and new samples. Live entries can replace their unit metadata in place. */
export function seriesSnapshot(
	bindings: readonly WidgetBinding[],
	preferredUnits: UnitPreferences,
	angleWrap: string | undefined,
) {
	const entries = bindings.filter((binding) => graphSection(binding.role) !== 'bands');
	const bands = bindings.filter((binding) => graphSection(binding.role) === 'bands');
	function read() {
		const scales = seriesUnits(entries, preferredUnits, angleWrap);
		const lines = entries.flatMap((binding, index): PlotSeries[] => {
			const line = {
				binding: binding.id,
				axis: graphSection(binding.role) === 'right' ? ('y2' as const) : ('y' as const),
				color: bindingColor(binding, index),
				hidden: binding.hidden,
				...scales.units.get(binding.id)!,
			};
			return binding.entry
				? [
						{ ...line, id: binding.id, entry: binding.entry, dash: sourceDash(binding.source?.index ?? 0) },
						...binding.others.map((other) => ({
							...line,
							id: `${binding.id}:${other.source.id}`,
							entry: other.entry,
							dash: sourceDash(other.source.index),
						})),
					]
				: [];
		});
		return { units: scales, series: lines, bandBindings: bands, plotted: entries };
	}
	let metadata = entries.map(({ entry }) => entry?.metadata);
	let current = read();
	return () => {
		if (entries.some(({ entry }, i) => entry?.metadata !== metadata[i])) {
			metadata = entries.map(({ entry }) => entry?.metadata);
			current = read();
		}
		return current;
	};
}

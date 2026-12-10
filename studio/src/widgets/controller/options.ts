import { getEntry, type Entry } from '@/data/data-store';
import type { PaneNode } from '@doglog/dashboards/panes/layout';
import { findController, hasControllerData, inferLayout } from '@/widgets/controller/data';
import { freeControllerPorts } from '@doglog/dashboards/widgets/controller/ports';
import { widgetDefinitions } from '@doglog/dashboards/widgets/definitions';
import { withDeviceOptions } from '@/widgets/device-options';

/**
 * The first controller another controller widget in `layout` doesn't show, preferring ones that were plugged in, so
 * adding controller widgets shows the driver's controller, then the operator's
 */
export function nextController(layout: PaneNode, entryOf: (name: string) => Entry | undefined): string {
	const free = freeControllerPorts(layout);
	const port = free.find((other) => hasControllerData(findController(other, entryOf))) ?? free[0] ?? 0;
	return String(port);
}

export const controllerOptions = withDeviceOptions(widgetDefinitions.controller, {
	controller: { initial: (layout) => nextController(layout, getEntry) },
	layout: { infer: (_, earlier) => inferLayout(findController(Number(earlier['controller']), getEntry)) },
});

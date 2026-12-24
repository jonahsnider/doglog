import { getSource } from '@/data/source-store';
import { sentInputsStore } from '@/simulator/connection';
import { getEntry, type Entry } from '@/data/data-store';
import type { PaneNode } from '@doglog/dashboards/panes/layout';
import { type ControllerState, findController, hasControllerData, inferLayout } from '@/widgets/controller/data';
import { freeControllerPorts } from '@doglog/dashboards/widgets/controller/ports';
import { widgetDefinitions } from '@doglog/dashboards/widgets/definitions';
import { withDeviceOptions } from '@/widgets/device-options';

/** Prefer unused ports Studio drives, then ports with recorded inputs. */
export function nextController(
	layout: PaneNode,
	entryOf: (name: string) => Entry | undefined,
	sent?: ReadonlyMap<number, ControllerState>,
): string {
	const free = freeControllerPorts(layout);
	const port =
		free.find((other) => sent?.has(other) === true) ??
		free.find((other) => hasControllerData(findController(other, entryOf))) ??
		free[0] ??
		0;
	return String(port);
}

export const controllerOptions = withDeviceOptions(widgetDefinitions.controller, {
	controller: {
		initial: (layout) =>
			nextController(layout, getEntry, getSource()?.type === 'live' ? sentInputsStore.get() : undefined),
	},
	layout: { infer: (_, earlier) => inferLayout(findController(Number(earlier['controller']), getEntry)) },
});

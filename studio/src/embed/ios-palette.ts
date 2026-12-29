import type { PaletteItem } from '@/commands/palette-items';
import { withNested } from '@/commands/palette-search';
import { paneWidgetItems } from '@/commands/widget-palette-items';
import { getDashboard } from '@/dashboards/dashboards';
import { isMobileLayout } from '@/lib/mobile-layout';
import { getBindingSources } from '@/widgets/source-entries';
import { findPane } from '@doglog/dashboards/panes/layout';

type WidgetCommand = {
	id: string;
	label: string;
	detail?: string | undefined;
	checked: boolean;
	items?: WidgetCommand[] | undefined;
};

function paneItems(paneId: string): PaletteItem[] {
	const dashboard = getDashboard('viewer');
	const pane = dashboard && findPane(dashboard.layout, paneId);
	// The native apps change the widget themselves, since only the library can save its new type
	return pane
		? paneWidgetItems(dashboard, pane, getBindingSources(), isMobileLayout()).filter(({ id }) => id !== 'widget:change')
		: [];
}

function describe({ id, label, detail, checked, items }: PaletteItem): WidgetCommand {
	return { id, label, detail, checked: checked === true, items: items?.().map((item) => describe(item)) };
}

/** The shown widget's commands for the native command palettes */
export const paletteControls = {
	widgetCommands: (paneId: string) => paneItems(paneId).map((item) => describe(item)),
	runWidgetCommand(paneId: string, id: string) {
		const item = withNested(paneItems(paneId)).find((other) => other.id === id);
		if (!item) {
			throw new Error('This widget changed. Reopen the command palette.');
		}
		item.run?.();
	},
};

// The command palette's items for the focused pane's widget
import LayoutDashboardIcon from 'lucide-react/icons/layout-dashboard';
import type { RegisteredRouter } from '@tanstack/react-router';
import Settings2Icon from 'lucide-react/icons/settings-2';
import ShapesIcon from 'lucide-react/icons/shapes';
import ZapIcon from 'lucide-react/icons/zap';
import { paneCommandDashboard } from '@/commands/dashboard-commands';
import type { Dashboard } from '@/dashboards/dashboards';
import type { MenuEntry } from '@/components/app-context-menu';
import { getFocusedPane, updateLayout } from '@/dashboards/panes';
import { type Entry, getEntry } from '@/data/data-store';
import { type Pane, type PaneNode, setPaneWidget } from '@doglog/dashboards/panes/layout';
import { widgetMenuItems } from '@/panes/widget-menu';
import { optionChoices } from '@/panes/option-choices';
import { widgetOptionsPane } from '@/panes/widget-options-handle';
import {
	type BindingSource,
	changeWidgetType,
	createWidget,
	resolveWidgetBindings,
	widgetBindings,
} from '@doglog/dashboards/widgets/bindings';
import {
	inferredOption,
	initialOptions,
	optionValues,
	pickedOption,
	setWidgetOption,
} from '@doglog/dashboards/widgets/options';
import { getExtensionWidgets } from '@/extensions/registration';
import { getWidgetType, widgetTypes } from '@/widgets/registry';
import { widgetTitle } from '@doglog/dashboards/widgets/widget-definition';
import type { PaletteItem } from '@/commands/palette-items';

/** The command palette's items for a widget's menu items, ex. a graph's Reset view */
function menuItems(
	entries: readonly MenuEntry[],
	id: string,
	detail: string,
	target: PaletteItem['target'],
): PaletteItem[] {
	return entries.flatMap((entry): PaletteItem[] => {
		if (entry === 'separator' || ('disabled' in entry && entry.disabled === true)) {
			return [];
		}
		const item = {
			id: `${id}:${entry.label}`,
			label: entry.label,
			icon: ZapIcon,
			kind: 'Widget',
			detail,
			target,
		} as const;
		if ('onSelect' in entry) {
			return [{ ...item, run: entry.onSelect }];
		}
		if ('items' in entry) {
			return [{ ...item, items: () => menuItems(entry.items, item.id, detail, target) }];
		}
		// Widgets don't add checkboxes or choices to their menus' actions
		return [];
	});
}

/** The focused pane's widget's commands */
export function widgetItems(
	router: RegisteredRouter,
	sources: readonly BindingSource<Entry>[],
	mobile: boolean,
): PaletteItem[] {
	const dashboard = paneCommandDashboard(router);
	return dashboard ? paneWidgetItems(dashboard, getFocusedPane(dashboard), sources, mobile) : [];
}

/**
 * A pane's widget's commands: adding or changing its widget, its options, and the actions it adds to its
 * menu. Options with their own controls are left to the widget options, which it can open.
 */
export function paneWidgetItems(
	dashboard: Dashboard,
	pane: Pane,
	sources: readonly BindingSource<Entry>[],
	mobile: boolean,
): PaletteItem[] {
	const { widget } = pane;
	const type = widget && getWidgetType(widget.type);
	const update = (operation: (layout: PaneNode) => PaneNode) => updateLayout(dashboard.id, operation);
	const bindings = type ? resolveWidgetBindings(type, widget, widgetBindings(widget), () => undefined, sources) : [];
	const values = type ? optionValues(type, widget, bindings, mobile) : {};
	const detail = type && widgetTitle(type, values);
	// Like the pane's title
	const target = { icon: type?.icon ?? LayoutDashboardIcon, label: detail ?? widget?.type ?? 'Empty pane' };
	const items: PaletteItem[] = [];

	if (dashboard.locked !== true) {
		items.push({
			id: 'widget:change',
			label: widget === undefined ? 'Add widget' : 'Change widget',
			icon: ShapesIcon,
			kind: 'Widget',
			detail,
			target,
			items: () =>
				[...widgetTypes, ...getExtensionWidgets()].map((other): PaletteItem => ({
					id: `widget:change:${other.id}`,
					label: other.name,
					icon: other.icon,
					kind: 'Widget',
					checked: other === type,
					run:
						other === type
							? undefined
							: () =>
									update((layout) =>
										widget === undefined
											? setPaneWidget(layout, pane.id, createWidget(other, undefined, initialOptions(other, layout)))
											: changeWidgetType(layout, pane.id, other, getEntry),
									),
				})),
		});
	}
	if (!type || detail === undefined) {
		return items;
	}

	if ((type.options?.length ?? 0) > 0) {
		items.push({
			id: 'widget:options',
			label: 'Widget options',
			icon: Settings2Icon,
			kind: 'Widget',
			detail,
			run: () => widgetOptionsPane.set(pane.id),
		});
	}
	// A locked dashboard's widgets keep their choices, see the dashboards spec
	for (const option of dashboard.locked === true ? [] : (type.options ?? [])) {
		// Text options and ones with a menu have their own controls in the widget options
		if (!('choices' in option) || option.menu) {
			continue;
		}
		const picked = pickedOption(widget, option);
		const all = optionChoices(option, picked);
		const choiceLabel = (id: string) => all.find((choice) => choice.id === id)?.label ?? id;
		const inferred = inferredOption(option, bindings, values, mobile);
		const auto = inferred === undefined ? [] : [{ id: undefined, label: `Auto (${choiceLabel(inferred)})` }];
		const choices = [...auto, ...all];
		// Like the widget options, Auto is picked until another choice is, or the default without Auto
		const current = picked ?? (inferred === undefined ? option.default : undefined);
		items.push({
			id: `widget:option:${option.id}`,
			label: option.label,
			icon: Settings2Icon,
			kind: 'Widget',
			detail: choices.find((choice) => choice.id === current)?.label,
			target,
			items: () =>
				choices.map((choice) => ({
					id: `widget:option:${option.id}:${choice.id ?? ''}`,
					label: choice.label,
					// Choices have no icons of their own
					icon: Settings2Icon,
					kind: 'Widget',
					checked: choice.id === current,
					run: () => update((layout) => setWidgetOption(layout, pane.id, option.id, choice.id)),
				})),
		});
	}

	// Widgets add their menu items while they're shown in the pane
	const element = document.querySelector(`[data-pane-id="${CSS.escape(pane.id)}"]`);
	const { actions = [] } = element ? widgetMenuItems(pane.id, undefined, element, undefined) : {};
	items.push(...menuItems(actions, 'widget:action', detail, target));
	return items;
}

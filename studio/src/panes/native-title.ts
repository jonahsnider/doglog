import type { Widget } from '@doglog/dashboards/panes/layout';
import { optionValues } from '@doglog/dashboards/widgets/options';
import { widgetTitle } from '@doglog/dashboards/widgets/widget-definition';
import { getWidgetType } from '@/widgets/registry';

/** A widget's name in its pane's header in the native apps, ex. "Controller 1" */
export function nativePaneTitle(widget: Widget | undefined): string | undefined {
	const type = widget && getWidgetType(widget.type);
	return type ? widgetTitle(type, optionValues(type, widget, [])) : widget?.type;
}

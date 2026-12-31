import { getEntry } from '@/data/data-store';
import { extensionWidgets } from '@/extensions/registration';
import { getExtensions, type Extension } from '@/extensions/manager';
import { getWidgetType } from '@/widgets/registry';

export function extensionWidgetType(id: string, extensions: readonly Extension[]) {
	const type = extensionWidgets(extensions).find((item) => item.id === id);
	if (!type) {
		return undefined;
	}
	const [extensionId, widgetId] = id.split('/');
	const extension = extensions.find((item) => item.active && item.manifest.id === extensionId);
	const widget = extension?.manifest.widgets.find((item) => item.id === widgetId);
	if (!widget) {
		return undefined;
	}
	return { ...type, roleIds: Object.keys(widget.bindings ?? {}) };
}

export const layoutContext = {
	widgetType: (id: string) => (id.includes('/') ? extensionWidgetType(id, getExtensions()) : getWidgetType(id)),
	entryOf: getEntry,
};

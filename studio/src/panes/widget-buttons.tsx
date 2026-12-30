import { useEditableDashboards } from '@/embed/options';
import * as stylex from '@stylexjs/stylex';
import ListTodoIcon from 'lucide-react/icons/list-todo';
import { use } from 'react';
import { shortcuts } from '@/commands/commands';
import { DashboardLockedContext } from '@/dashboards/lock-ui';
import { updateLayout } from '@/dashboards/panes';
import { toggleEditing } from '@/entries/editing';
import type { Widget } from '@doglog/dashboards/panes/layout';
import { NativeWidgetOptions } from '@/panes/native-widget-options';
import { PaneButton } from '@/panes/pane-button';
import { WidgetOptions } from '@/panes/widget-options';
import { setWidgetOption } from '@doglog/dashboards/widgets/options';
import type { WidgetBinding, WidgetType } from '@/widgets/widget-type';
import { bindsEntries } from '@doglog/dashboards/widgets/widget-definition';

const styles = stylex.create({
	contents: { display: 'contents' },
});

/**
 * A pane header's buttons for its widget: Edit entries, and Widget options for widgets with options. A locked dashboard
 * leaves out Edit entries, and only lets the video widget's options change, which are its video and sync.
 */
export function WidgetButtons({
	dashboardId,
	paneId,
	type,
	widget,
	bindings,
	editing,
	nativeToolbar,
}: {
	dashboardId: string;
	paneId: string;
	type: WidgetType;
	widget: Widget | undefined;
	bindings: readonly WidgetBinding[];
	/** Whether the entry browser is editing this widget's entries */
	editing: boolean;
	/** Whether a native app shows this pane's Widget options in its own toolbar */
	nativeToolbar: boolean;
}) {
	const locked = use(DashboardLockedContext);
	const editable = useEditableDashboards();
	const options = {
		paneId,
		type,
		widget,
		bindings,
		disabled: !editable || (locked && type.id !== 'video'),
		onOptionChange: (id: string, value: string | undefined) =>
			updateLayout(dashboardId, (layout) => setWidgetOption(layout, paneId, id, value)),
	};
	return (
		<>
			{bindsEntries(type) && !locked && import.meta.env.VITE_DOGLOG_IOS_RENDERER !== '1' && (
				// Marked so pressing it doesn't also switch editing to this pane, see `focusEditingPane()`
				<span data-edit-entries {...stylex.props(styles.contents)}>
					<PaneButton
						label={editing ? 'Stop editing entries' : 'Edit entries'}
						shortcut={shortcuts.editEntries}
						pressed={editing}
						onClick={() => toggleEditing(dashboardId, paneId)}
						icon={ListTodoIcon}
					/>
				</span>
			)}
			{(type.options?.length ?? 0) > 0 &&
				(import.meta.env.VITE_DOGLOG_IOS_RENDERER === '1' ? (
					<NativeWidgetOptions {...options} hasButton={!nativeToolbar} />
				) : (
					<WidgetOptions {...options} />
				))}
		</>
	);
}

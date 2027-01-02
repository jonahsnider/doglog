// A widget type as Studio shows it: its definition, see `@/widgets/widget-definition`, with how it's drawn and the parts
// of its options that use the device, ex. the camera streams the camera widget can pick from
import type { HotkeyChord } from '@tanstack/react-hotkeys';
import type { ReadonlyAtom } from '@tanstack/store';
import type { ComponentType, SVGProps } from 'react';
import type { Entry } from '@/data/data-store';
import type { PaneNode } from '@doglog/dashboards/panes/layout';
import type {
	OptionValues,
	WidgetBinding as DefinitionBinding,
	WidgetDefinition,
	WidgetOptionDefinition,
} from '@doglog/dashboards/widgets/widget-definition';

/** A widget option as Studio shows it, see `WidgetOptionDefinition` */
export type WidgetOption = WidgetOptionDefinition<Entry> & {
	/** Show fixed choices in a dropdown when they don't fit in a single segmented row. */
	readonly dropdown?: true;
	/** Choices listed after the fixed ones that can change, ex. fields from extensions. Use it with `openChoices`. */
	readonly moreChoices?: ReadonlyAtom<readonly { readonly id: string; readonly label: string }[]>;
	/**
	 * Lists the choices in a menu, with more from the user's own files and commands to change them, ex. the robot
	 * widget's robot projects. Use it with `openChoices`, so picked choices that aren't listed are kept, ex. a robot not
	 * added on this device, and the widget can say so.
	 */
	readonly menu?: OptionMenu;
	/** Overrides the standard control in the widget options, see `OptionControlProps` */
	readonly control?: ComponentType<OptionControlProps>;
};

export type OptionControlProps = {
	readonly disabled: boolean;
	readonly paneId: string;
	/** The value of each of the widget's options by option ID */
	readonly values: OptionValues;
	/** Picks an option's value, `undefined` unsets it */
	readonly setOption: (id: string, value: string | undefined) => void;
	/** Closes the widget options, ex. for a control that continues in the widget */
	readonly closeOptions: () => void;
};

export type OptionMenu = {
	/** Radio items for the choices listed after `choices`, which can change. Their labels are their IDs. */
	readonly Choices: ComponentType;
	/** Items for commands listed after the choices, which can pick a choice, `undefined` goes back to the default */
	readonly Commands: ComponentType<{ value: string; pick: (value: string | undefined) => void }>;
	/** Called when the user picks a choice from the menu, ex. to remember it for new widgets */
	readonly onPick?: (value: string) => void;
};

export type WidgetProps = {
	/**
	 * Bound entries in the order they were bound. There's at least one unless the type is `rendersEmpty`. Without data,
	 * none of them has an entry and the widget is hidden under a placeholder.
	 * Only Tuning writes to the robot. Read the cursor with `useCursorTime()` or `subscribeTimeline()` from `@/timeline/timeline`.
	 */
	readonly bindings: readonly WidgetBinding[];
	/** The value of each of the type's `options` by option ID: the string saved in the dashboard or its resolved default */
	readonly options: OptionValues;
	/** Picks an option's value, ex. from a control in the widget. `undefined` goes back to Auto or the default. */
	readonly setOption: (id: string, value: string | undefined) => void;
	/** The dashboard's layout, for widgets that follow others, ex. the swerve widget turns to match a field */
	readonly layout: PaneNode;
	/** The widget's pane, for state kept on the device instead of the dashboard, ex. the video widget's file access */
	readonly paneId: string;
};

export type WidgetType = Omit<WidgetDefinition<Entry>, 'options'> & {
	readonly description?: string;
	/** A Lucide icon, or a single color SVG imported with `?react` */
	readonly icon: ComponentType<SVGProps<SVGSVGElement>>;
	/** Picks this widget in a focused empty pane, or in the Change widget menu while it's open */
	readonly hotkey?: HotkeyChord;
	/** Rendered even with no entries or no data instead of the shared empty states, ex. the field shows the field */
	readonly rendersEmpty?: boolean;
	readonly options?: readonly WidgetOption[];
	/** Loads a lazy renderer alongside the dashboard route, so the saved pane doesn't start out with a spinner. */
	readonly preload?: () => Promise<unknown>;
	readonly component: ComponentType<WidgetProps>;
};

/** A bound entry as Studio's widgets show it, with the entry's values, see `WidgetBinding` in `@/widgets/widget-definition` */
export type WidgetBinding = DefinitionBinding<Entry>;

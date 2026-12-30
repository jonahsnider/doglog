// A widget's options as data, for the native apps to draw with their own controls. What picking each one does stays here,
// so the apps only send back what the user picked.
import type * as z from 'zod';
import type { Widget } from '@doglog/dashboards/panes/layout';
import type { WidgetBinding, WidgetType } from '@/widgets/widget-type';

export type NativeChoice = { readonly id: string; readonly label: string; readonly cloud?: boolean };

/** What the apps draw, the same in `WidgetOptions.swift` and `WidgetOptions.kt` */
type ControlData = {
	readonly id: string;
	readonly label: string;
	/** Shows the value without letting it change */
	readonly readOnly?: boolean;
} & (
	| {
			readonly kind: 'choice';
			readonly value: string;
			readonly choices: readonly NativeChoice[];
			/** Shows the few choices beside each other, for picking which controls are shown */
			readonly segmented?: true;
	  }
	/** A switch, number, or text, by the type in its JSON Schema */
	| {
			readonly kind: 'value';
			readonly value: boolean | number | string;
			readonly schema: z.core.JSONSchema.BaseSchema;
			/** Picks a number by dragging, shown with this unit */
			readonly slider?: { readonly unit: string };
			readonly keyboard?: 'url' | 'time';
	  }
	| {
			readonly kind: 'button';
			readonly destructive?: true;
			readonly disabled?: boolean;
			/** Continues in the widget, so the app closes the options first */
			readonly closes?: true;
	  }
	| {
			readonly kind: 'buttons';
			/** Picking one sends its index */
			readonly buttons: readonly { readonly label: string; readonly description: string }[];
	  }
);

export type NativeControl = ControlData & {
	/** Uses a value from the app, returns what's wrong with it, if anything */
	readonly set?: ((value: unknown) => string | undefined) | undefined;
};

export type NativeSection = { readonly title?: string; readonly controls: readonly NativeControl[] };

export type NativeOptionsInput = {
	paneId: string;
	type: WidgetType;
	widget: Widget | undefined;
	bindings: readonly WidgetBinding[];
	mobile: boolean;
	disabled: boolean;
	setOption: (id: string, value: string | undefined) => void;
	/** What the controls that use the device can pick from */
	device: {
		robots: readonly { name: string; cloud: boolean }[];
		cameras: readonly string[];
		logCameras: readonly string[];
		hasSource: boolean;
		muted: boolean;
		/** The kind of video the user is picking, before they pick one */
		videoKind: string | undefined;
		setVideoKind: (kind: string) => void;
		close: () => void;
	};
};

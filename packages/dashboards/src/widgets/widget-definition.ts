// A widget type as dashboards and agent commands know it: the entries it accepts, their roles, and its options, without
// how it's drawn or anything kept on the device. Studio's `WidgetType` adds the rest, see `studio/src/widgets/widget-type.ts`.
import type { EntryInfo } from '../data/entry-kind.ts';
import type { PaneNode } from '../panes/layout.ts';
import { deviceRobotParts, type PartEntry } from '../three/robot-parts.ts';
import type { BindableKind, WidgetOptionInfo } from './widget-info.ts';

/** A way a widget can show an entry, ex. the field draws a `Pose2d` as a robot or a ghost */
export type RoleOption = {
	/** Saved in dashboards, don't change it */
	readonly id: string;
	/** Shown in the legend's role picker, ex. `Ghost` */
	readonly label: string;
	/** Only offered as an explicit pick, even when other bindings have taken all the usual roles. */
	readonly manualOnly?: boolean;
	/** Only one binding in the widget may take this role. Explicit picks take priority over inferred roles. */
	readonly single?: boolean;
};

/** Which visible source an entry is from, see the widgets spec's several sources */
export type SourceTag = {
	readonly id: string;
	/** Short name for legends, ex. `Q12` or `Live` */
	readonly label: string;
	/** Position among the visible sources, the time base is 0. Picks the source's line style, see `sourceDash()`. */
	readonly index: number;
	/** Whether several sources are visible, so legends label which source each line is from */
	readonly labeled: boolean;
};

/** A bound entry as a widget shows it, see `resolveBindings()` */
export type WidgetBinding<E extends EntryInfo = EntryInfo> = {
	/** Tells apart bindings of the same entry, which can be bound more than once */
	readonly id: string;
	/** Bound entry name, ex. `/Arm/Angle` */
	readonly name: string;
	/**
	 * The entry from the top visible source that has one with this name and an accepted kind, or from the source the
	 * binding is pinned to. `undefined` when none do, show `<NoData />` for it.
	 */
	readonly entry: E | undefined;
	/** The source `entry` is from, `undefined` without an entry or outside a window's dashboards */
	readonly source: SourceTag | undefined;
	/** The same entry from the other visible sources, for widgets that draw several sources at once */
	readonly others: readonly { readonly entry: E; readonly source: SourceTag }[];
	/** The name of the source the binding is pinned to, see `Binding.pin` */
	readonly pin: string | undefined;
	/** Roles the entry can take in the widget, the inferred one first. Empty for widgets without roles. */
	readonly roles: readonly RoleOption[];
	/** The chosen or inferred role, `undefined` without a known type or for widgets without roles */
	readonly role: RoleOption | undefined;
	/** The role's label when it's worth showing: the entry has a choice of roles or is bound more than once */
	readonly roleLabel: string | undefined;
	/** Turned off from the legend, widgets with a legend list it but don't draw it */
	readonly hidden: boolean;
	/** Index of the color picked from the legend, widgets use it instead of their own, see `bindingColor()` */
	readonly color: number | undefined;
	/** Whether the field draws it see-through, `undefined` when it can't be, see `setBindingGhost()` */
	readonly ghost: boolean | undefined;
	/** The robot picked to draw the binding as, ex. a field robot's robot project, see `setBindingPick()` */
	readonly robot: string | undefined;
	/** The field camera's advertised name and horizontal field of view in degrees */
	readonly camera?: { readonly name?: string | undefined; readonly fov?: number | undefined };
	/** How the binding can be connected to others, see `WidgetDefinition.connects` */
	readonly connects: Connects | undefined;
	/** Bindings connected to this one, which the widget draws from, ex. the field draws lines from a robot to seen tags */
	readonly sources: readonly WidgetBinding<E>[];
};

/**
 * How a binding can be connected to others, see `canConnect()`:
 * - `single`: shows one position, ex. a point, that lines are drawn from
 * - `carrier`: a `single` binding others can also be attached to, ex. a robot
 * - `many`: shows many positions, ex. a path
 * - `attached`: drawn on the carriers it's connected from instead of with lines, ex. a mechanism on a robot
 */
export type Connects = 'single' | 'carrier' | 'many' | 'attached';

/** Whether `target` can be connected from `source`: lines start at single positions, and attach only to carriers */
export function canConnect(source: Pick<WidgetBinding, 'connects'>, target: Pick<WidgetBinding, 'connects'>): boolean {
	if (source.connects !== 'single' && source.connects !== 'carrier') {
		return false;
	}
	return target.connects === 'attached' ? source.connects === 'carrier' : target.connects !== undefined;
}

/** Option values by option ID, every option has one */
export type OptionValues = Readonly<Record<string, string>>;

/**
 * A setting shown in the widget options, saved in dashboards. Prefer inferring from entries over adding options, and
 * keep them few: they override what can be inferred, or pick what can't be (ex. which way the field faces).
 */
export type WidgetOptionDefinition<E extends EntryInfo = EntryInfo> = WidgetOptionInfo & {
	/**
	 * Infers the Auto choice from the bindings, earlier options, or phone layout. Returns `undefined` to use the default.
	 */
	readonly infer?: (
		bindings: readonly WidgetBinding<E>[],
		earlier: OptionValues,
		mobile: boolean,
	) => string | undefined;
	/** The choice a newly added widget starts with in `layout`, as if it was picked, ex. a controller not shown yet */
	readonly initial?: (layout: PaneNode) => string | undefined;
	/**
	 * Turns a value an agent set into the one saved, ex. the video widget saves a file's name and keeps its path on the
	 * device. Throws an error explaining why the value can't be used.
	 */
	readonly fromAgent?: (value: string, paneId: string) => string;
};

export type WidgetDefinition<E extends EntryInfo = EntryInfo> = {
	/** Saved in dashboards, don't change it */
	readonly id: string;
	/** Shown in the pane header and widget picker, ex. `Swerve` */
	readonly name: string;
	/** Kinds of entries that can be bound, none for widgets that don't show entries (ex. the notepad) */
	readonly accepts: readonly BindableKind[];
	/**
	 * Roles an accepted entry can take, the inferred one first, given the parts of the widget's robot, see
	 * `widgetParts()`. Narrows `accepts` too: entries with no roles aren't accepted. Widgets without roles show every
	 * entry the same way.
	 */
	readonly roles?: (entry: EntryInfo, parts: readonly PartEntry[]) => readonly RoleOption[];
	/**
	 * Infers a binding's role from the bindings before it, ex. the field draws the first pose as a robot and later ones as
	 * ghosts. Without it, or when it returns `undefined`, a binding takes the first role no other binding of its entry has.
	 */
	readonly inferRole?: (
		roles: readonly RoleOption[],
		earlier: readonly WidgetBinding<E>[],
		entry: EntryInfo,
	) => RoleOption | undefined;
	/** How a binding can be connected to others from the legend, `undefined` for bindings that can't be connected */
	readonly connects?: (binding: WidgetBinding<E>) => Connects | undefined;
	/** Entries bound to a newly added widget, ex. the console's `/console` and `/messages` */
	readonly defaultEntryNames?: readonly string[];
	/**
	 * Settings shown in the widget options, see `WidgetOptionDefinition`. Widgets don't build their own settings UI or
	 * pane header buttons. Settings for one binding, ex. a camera's feed, go on its legend row instead.
	 */
	readonly options?: readonly WidgetOptionDefinition<E>[];
	/**
	 * Picks an option from an entry dropped on the widget instead of binding it, ex. the controller shows the dropped
	 * entry's controller. Entries it returns `undefined` for can't be dropped.
	 */
	readonly optionFromEntry?: (name: string) => { readonly id: string; readonly value: string } | undefined;
	/** Shown in the pane header and suggested dashboard names instead of `name`, ex. `Controller 2` */
	readonly title?: (options: OptionValues) => string;
};

/** The widget's name in its pane header and suggested dashboard names, see `WidgetDefinition.title` */
export function widgetTitle(type: Pick<WidgetDefinition, 'name' | 'title'>, options: OptionValues): string {
	return type.title?.(options) ?? type.name;
}

/** Whether entries can be bound to the widget at all */
export function bindsEntries(type: Pick<WidgetDefinition, 'accepts'>): boolean {
	return type.accepts.length > 0;
}

/**
 * Whether a widget can show an entry, given the parts of its robot, see `widgetParts()`. A field without a robot has no
 * part roles. Robot widgets can take entries for any robot on the device.
 */
export function acceptsEntry<E extends EntryInfo>(
	type: Pick<WidgetDefinition<E>, 'id' | 'accepts' | 'roles'>,
	entry: E,
	parts: readonly PartEntry[] = type.id === 'robot' ? Object.values(deviceRobotParts()).flat() : [],
): boolean {
	return (type.accepts as readonly string[]).includes(entry.kind) && (type.roles?.(entry, parts).length ?? 1) > 0;
}

/**
 * Whether an entry can be dropped on the widget, to bind it or to pick an option from it (see `optionFromEntry`). Entries
 * missing from the source (`entry` is `undefined`) might be accepted once they're loaded.
 */
export function acceptsDrop<E extends EntryInfo>(
	type: Pick<WidgetDefinition<E>, 'id' | 'accepts' | 'roles' | 'optionFromEntry'>,
	name: string,
	entry: E | undefined,
	parts?: readonly PartEntry[],
): boolean {
	if (type.optionFromEntry) {
		return type.optionFromEntry(name) !== undefined;
	}
	return entry === undefined ? bindsEntries(type) : acceptsEntry(type, entry, parts);
}

/** `options` with what's added to each by option ID, ex. how it's inferred. Throws for IDs none of them have. */
export function extendOptions<O extends WidgetOptionInfo, P extends object>(
	options: readonly O[],
	parts: Readonly<Record<string, P>>,
): (O & Partial<P>)[] {
	const missing = Object.keys(parts).filter((id) => !options.some((option) => option.id === id));
	if (missing.length > 0) {
		throw new Error(`There's no option \`${missing.join('`, `')}\` to extend.`);
	}
	return options.map((option) => ({ ...option, ...parts[option.id] }));
}

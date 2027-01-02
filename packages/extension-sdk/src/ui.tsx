import { useSelector } from '@tanstack/react-store';
import { useEffect, useLayoutEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import { snapshot } from './client.ts';
import './widget.ts';
import type { Entry, FieldShape, FieldPoint, FieldOverlayDrag, Source, TimeRange } from './protocol.ts';
import {
	createScope,
	sharedScope,
	type BoundEntry,
	type LocalTimes,
	type Mounted,
	type RendererProps,
	type RendererScope,
	type WidgetType,
} from './renderer.ts';
import { resolve, sourceId, type EntryRef, type SourceRef } from './selection.ts';
export type { WidgetType } from './renderer.ts';
export type { EntryRef, SourceRef } from './selection.ts';

type Styling = { readonly className?: string | undefined; readonly style?: CSSProperties | undefined };

// The latest callbacks, so a new function each render doesn't draw the widget again
function useLatest<T>(value: T) {
	const ref = useRef(value);
	useLayoutEffect(() => {
		ref.current = value;
	});
	return ref;
}

/** Draws one of Studio's components in an element, which has `hostStyle` until the page styles it */
function useStudioElement<Name extends keyof RendererProps>(
	name: Name,
	hostStyle: string,
	props: RendererProps[Name],
	local?: LocalTimes,
) {
	const ref = useRef<HTMLDivElement>(null);
	const current = useRef<{ mounted: Mounted<Name>; scope: RendererScope } | undefined>(undefined);
	const latest = useLatest({ props, local });
	const ownTime = local?.time !== undefined;
	const ownView = local?.visibleRange !== undefined;
	// Compares what they say, since pages usually write them inline
	const key = JSON.stringify(props);
	const localKey = JSON.stringify([local?.time, local?.visibleRange]);

	useLayoutEffect(() => {
		const element = ref.current!;
		const root = element.shadowRoot ?? element.attachShadow({ mode: 'open' });
		const style = document.createElement('style');
		style.textContent = `:host{${hostStyle}}`;
		root.append(style);
		return () => style.remove();
	}, [hostStyle]);
	useEffect(() => {
		const element = ref.current!;
		const own = ownTime || ownView;
		let disposed = false;
		let failure: HTMLElement | undefined;
		const loading = own ? createScope({ ownTime, ownView }) : sharedScope();
		loading.then(
			(scope) => {
				if (disposed) {
					if (own) scope.dispose();
					return;
				}
				const { props: shown, local: times } = latest.current;
				if (own && times) scope.setTimes(times);
				current.current = { mounted: scope.mount(element, name, shown), scope };
			},
			(error: unknown) => {
				if (disposed) return;
				console.error(error);
				failure = document.createElement('p');
				failure.setAttribute('role', 'alert');
				failure.textContent = error instanceof Error ? error.message : String(error);
				element.shadowRoot!.append(failure);
			},
		);
		return () => {
			disposed = true;
			failure?.remove();
			const { mounted, scope } = current.current ?? {};
			current.current = undefined;
			mounted?.unmount();
			if (own) scope?.dispose();
		};
	}, [name, ownTime, ownView, latest]);
	useEffect(() => current.current?.mounted.update(latest.current.props), [key, latest]);
	useEffect(() => {
		if (ownTime || ownView) current.current?.scope.setTimes(latest.current.local!);
	}, [localKey, ownTime, ownView, latest]);
	return ref;
}

/** An entry with how the widget shows it, or just the entry. A name shows the entry from every visible source. */
export type WidgetEntry =
	| Exclude<EntryRef, undefined>
	| {
			readonly entry: EntryRef;
			/** How the widget shows the entry, ex. `right` for a graph's right axis. Picked from its type by default. */
			readonly role?: string | undefined;
			/** Number of a color in Studio's palette, starting at 1. */
			readonly color?: number | undefined;
			/** Start with the entry hidden. People can show it from the legend. */
			readonly hidden?: boolean | undefined;
			/** Draw a pose as a ghost robot. */
			readonly ghost?: boolean | undefined;
			/**
			 * Name of the robot to draw a field's pose as, see `useRobots`. Defaults to the first robot entry's, then the one
			 * Studio's widgets use.
			 */
			readonly robot?: string | undefined;
	  };
/** An option's value. Studio picks it from the entries when it's `undefined`. */
type OptionValue = string | number | boolean | undefined;
export type WidgetOptions = Readonly<Record<string, OptionValue>>;

export type CommonWidgetProps<Options extends object = WidgetOptions> = Styling & {
	/** Whether people can use the widget with a pointer or keyboard. Defaults to `true`. */
	readonly interactive?: boolean | undefined;
	/** Show this time instead of following Studio's timeline, in seconds from its start. */
	readonly time?: number | undefined;
	/** Called when someone picks a time in a widget with its own `time`. */
	readonly onTimeChange?: ((time: number) => void) | undefined;
	/** Show this range instead of the one Studio's graphs show, in seconds from the timeline's start. */
	readonly visibleRange?: TimeRange | undefined;
	/** Called when someone zooms or pans a widget with its own `visibleRange`. */
	readonly onVisibleRangeChange?: ((range: TimeRange) => void) | undefined;
	/** Called with every option after someone changes one in the widget, ex. a field's view. */
	readonly onOptionsChange?: ((options: Options) => void) | undefined;
};
type EntriesProps = {
	/** The entries to show. Leave out to show the widget's usual ones, if it has any. */
	readonly entries?: readonly WidgetEntry[] | undefined;
};
type ShapesProps = {
	/** Shapes to draw on a field, in the same format as `setFieldOverlay`. Nothing is drawn if any is invalid. */
	readonly shapes?: readonly FieldShape[] | undefined;
	/** Called with the `id` of a shape someone clicks, if it has one. */
	readonly onShapeClick?: ((id: string, point: FieldPoint) => void) | undefined;
	readonly onFieldClick?: ((point: FieldPoint) => void) | undefined;
	readonly onShapeDrag?: ((drag: Omit<FieldOverlayDrag, 'name'>) => void) | undefined;
};
export type WidgetProps = CommonWidgetProps &
	EntriesProps &
	ShapesProps & { readonly type: WidgetType; readonly options?: WidgetOptions | undefined };

type Snapshot = ReturnType<typeof snapshot.get>;
function bind(data: Snapshot, shown: WidgetEntry): BoundEntry | undefined {
	const { entry, ...settings } = typeof shown === 'object' && 'entry' in shown ? shown : { entry: shown as EntryRef };
	if (typeof entry === 'string') return { name: entry, ...settings };
	const found = resolve(data, entry);
	return found && { name: found.name, source: found.source.id, ...settings };
}

function encode(options: WidgetOptions): Record<string, string> {
	return Object.fromEntries(
		Object.entries(options).flatMap(([id, value]) =>
			value === undefined ? [] : [[id, typeof value === 'boolean' ? (value ? 'on' : 'off') : String(value)]],
		),
	);
}

/** One of Studio's widgets, drawn in the page. It fills its container, so give one of them a height. */
export function Widget({
	type,
	entries,
	options = {},
	onOptionsChange,
	interactive,
	time,
	onTimeChange,
	visibleRange,
	onVisibleRangeChange,
	shapes,
	onShapeClick,
	onFieldClick,
	onShapeDrag,
	className,
	style,
}: WidgetProps) {
	const latest = useLatest({
		onFieldClick,
		onShapeDrag,
		onShapeClick,
		onOptionsChange,
		onTimeChange,
		onVisibleRangeChange,
	});
	const bound = useSelector(
		snapshot,
		(s) => JSON.stringify(entries?.flatMap((entry) => bind(s, entry) ?? [])) as string | undefined,
	);
	const ref = useStudioElement(
		'widget',
		'display:block;box-sizing:border-box;height:100%',
		{
			widget: type,
			entries: bound === undefined ? undefined : (JSON.parse(bound) as BoundEntry[]),
			options: encode(options),
			onOptionsChange: (next) => latest.current.onOptionsChange?.(next),
			interactive,
			shapes: shapes ?? (onFieldClick ? [] : undefined),
			onShapeClick: (id, point) => latest.current.onShapeClick?.(id, point),
			onFieldClick: (point) => latest.current.onFieldClick?.(point),
			onShapeDrag: (drag) => latest.current.onShapeDrag?.(drag),
		},
		{
			time,
			onTimeChange: (next) => latest.current.onTimeChange?.(next),
			visibleRange,
			onVisibleRangeChange: (next) => latest.current.onVisibleRangeChange?.(next),
		},
	);
	return <div ref={ref} className={className} style={style} />;
}

const numeric = new Set(['fov', 'controller', 'columns']);
const onOff = new Set(['axisValues', 'serpentine']);
function decode(options: WidgetOptions): WidgetOptions {
	return Object.fromEntries(
		Object.entries(options).map(([id, value]) => [
			id,
			numeric.has(id) || (id === 'season' && /^\d{4}$/u.test(String(value)))
				? Number(value)
				: onOff.has(id)
					? value === 'on'
					: value,
		]),
	);
}

/** A component for one widget type, whose own `options` are props */
function widget<Options extends object, Entries extends object = EntriesProps>(
	type: WidgetType,
	options: readonly (keyof Options & string)[],
) {
	type Props = CommonWidgetProps<Options> & Entries & Options;
	function StudioWidget(props: Props) {
		const { onOptionsChange, entry, ...common } = props as CommonWidgetProps<Options> &
			EntriesProps & { readonly entry?: WidgetEntry | undefined };
		return (
			<Widget
				{...common}
				{...('entry' in props && { entries: entry === undefined ? [] : [entry] })}
				type={type}
				options={Object.fromEntries(options.map((id) => [id, props[id] as OptionValue]))}
				onOptionsChange={onOptionsChange && ((next) => onOptionsChange(decode(next) as Options))}
			/>
		);
	}
	StudioWidget.displayName = type[0]!.toUpperCase() + type.slice(1);
	return StudioWidget;
}

export type GraphOptions = {
	/** Keep angles within one turn. Defaults to `off`. */
	readonly angleWrap?: 'off' | 'signed' | 'positive' | undefined;
};
export type FieldOptions = {
	readonly view?: '2d' | '3d' | undefined;
	/**
	 * Year of the field, or the ID of one from `fields` in the extension's manifest, see `FieldDefinition`. Picked from
	 * the log by default.
	 */
	readonly season?: number | string | undefined;
	/** Where WPILib's origin is: `blue-wall` for 2026 and earlier, `center` for 2027. */
	readonly coordinates?: 'blue-wall' | 'center' | undefined;
	readonly orientation?: 'blue-left' | 'red-left' | 'blue-top' | 'red-top' | undefined;
	readonly stagedGamePieces?: 'shown' | 'hidden' | undefined;
	readonly fieldBorder?: 'solid' | 'see-through' | undefined;
	/** Vertical field of view of the 3D camera, from 30 to 90 degrees. */
	readonly fov?: number | undefined;
};
type RobotOption = {
	/** Name of the robot to draw, see `useRobots`. Defaults to the one Studio's widgets use. */
	readonly robot?: string | undefined;
};
export type RobotOptions = RobotOption & { readonly view?: '2d' | '3d' | undefined };
export type SwerveOptions = RobotOption;
export type ControllerOptions = {
	/** Driver Station port, from 0 to 5. */
	readonly controller?: number | undefined;
	readonly layout?: 'xbox' | 'playstation' | undefined;
	readonly axisValues?: boolean | undefined;
};
export type LedsOptions = {
	readonly columns?: number | undefined;
	readonly order?: 'row' | 'column' | undefined;
	readonly start?: 'upper-left' | 'lower-left' | 'upper-right' | 'lower-right' | undefined;
	readonly serpentine?: boolean | undefined;
};
type NoOptions = Record<never, never>;

export const Value = widget<NoOptions, { readonly entry: WidgetEntry | undefined }>('value', []);
export const Graph = widget<GraphOptions>('graph', ['angleWrap']);
export const Field = widget<FieldOptions, EntriesProps & ShapesProps>('field', [
	'view',
	'season',
	'coordinates',
	'orientation',
	'stagedGamePieces',
	'fieldBorder',
	'fov',
]);
export const Robot = widget<RobotOptions>('robot', ['view', 'robot']);
export const Swerve = widget<SwerveOptions>('swerve', ['robot']);
export const Histogram = widget<NoOptions>('histogram', []);
export const Table = widget<NoOptions>('table', []);
export const Console = widget<NoOptions>('console', []);
export const Controller = widget<ControllerOptions, NoOptions>('controller', ['controller', 'layout', 'axisValues']);
export const Leds = widget<LedsOptions>('leds', ['columns', 'order', 'start', 'serpentine']);

type FieldLabel = {
	readonly label: string;
	/** Hide the label but keep it for screen readers. */
	readonly isLabelHidden?: boolean | undefined;
	readonly isDisabled?: boolean | undefined;
};

/** The icon Studio shows for an entry's type, ex. `double` or `struct:Pose2d`. */
export function EntryIcon({ type, className, style }: Styling & { readonly type: string }) {
	const ref = useStudioElement('entryIcon', 'display:inline-flex;vertical-align:middle', { type });
	return <span ref={ref} className={className} style={style} />;
}

/** An entry's value, formatted like Studio's entry list. */
export function ValueDisplay({
	entry,
	time,
	className,
	style,
}: Styling & {
	readonly entry: EntryRef;
	/** Seconds from the start of the timeline. Follows the cursor by default. */
	readonly time?: number | undefined;
}) {
	const found = useSelector(snapshot, (s) => resolve(s, entry));
	const ref = useStudioElement('valueDisplay', 'display:inline-flex;max-width:100%', {
		entry: found && { name: found.name, source: found.source.id },
		time,
	});
	return <span ref={ref} className={className} style={style} />;
}

/** A time, formatted like Studio's timeline. */
export function TimeDisplay({
	time,
	className,
	style,
}: Styling & {
	/** Seconds from the start of the timeline. Follows the cursor by default. */
	readonly time?: number | undefined;
}) {
	const ref = useStudioElement('timeDisplay', 'display:inline', { time });
	return <span ref={ref} className={className} style={style} />;
}

/** A field for picking one of the visible sources' entries, with search. */
export function EntryPicker({
	value,
	source,
	onChange,
	className,
	style,
	...field
}: Styling &
	FieldLabel & {
		readonly value: EntryRef;
		/** Only list this source's entries. Lists every visible source's by default. */
		readonly source?: SourceRef | undefined;
		/** Only list entries of these types or kinds, ex. `struct:Pose2d` or `number`. */
		readonly types?: readonly string[] | undefined;
		readonly placeholder?: string | undefined;
		readonly onChange: (entry: Entry | undefined) => void;
	}) {
	const found = useSelector(snapshot, (s) => resolve(s, value));
	const only = useSelector(snapshot, (s) => (source === undefined ? undefined : (sourceId(s.catalog, source) ?? '')));
	const ref = useStudioElement('entryPicker', 'display:block', {
		...field,
		value: found && { name: found.name, source: found.source.id },
		source: only,
		onChange: useStable((next: { name: string; source: string } | undefined) =>
			onChange(next && resolve(snapshot.get(), next.name, next.source)),
		),
	});
	return <div ref={ref} className={className} style={style} />;
}

/** A field for picking one of the visible sources. */
export function SourcePicker({
	value,
	onChange,
	className,
	style,
	...field
}: Styling & FieldLabel & { readonly value: SourceRef | undefined; readonly onChange: (source: Source) => void }) {
	const id = useSelector(snapshot, (s) => (value === undefined ? undefined : sourceId(s.catalog, value)));
	const ref = useStudioElement('sourcePicker', 'display:block', {
		...field,
		value: id,
		onChange: useStable((next: string) => {
			const picked = snapshot.get().catalog.sources.find((source) => source.id === next);
			if (picked) onChange(picked);
		}),
	});
	return <div ref={ref} className={className} style={style} />;
}

/** A field for picking a range of the timeline. Without a `value` it changes the range Studio's graphs show. */
export function TimeRangePicker({
	value,
	onChange,
	className,
	style,
	...field
}: Styling &
	FieldLabel &
	(
		| { readonly value: TimeRange; readonly onChange: (range: TimeRange) => void }
		| { readonly value?: undefined; readonly onChange?: undefined }
	)) {
	const change = useStable((range: TimeRange) => onChange?.(range));
	const ref = useStudioElement('timeRangePicker', 'display:block', {
		...field,
		value,
		onChange: onChange && change,
	});
	return <div ref={ref} className={className} style={style} />;
}

/** The same function every render, calling the latest `callback` */
function useStable<Args extends unknown[]>(callback: (...args: Args) => void): (...args: Args) => void {
	const latest = useLatest(callback);
	return useMemo(
		() =>
			(...args: Args) =>
				latest.current(...args),
		[latest],
	);
}

/**
 * Styles the page with Studio's theme, fonts and component styles, so Astryx components the extension bundles match
 * Studio. Every component here already does.
 */
export function StudioTheme({ children }: { readonly children?: ReactNode }) {
	const ref = useStudioElement('theme', 'display:none', {});
	return (
		<>
			{children}
			<div ref={ref} hidden />
		</>
	);
}

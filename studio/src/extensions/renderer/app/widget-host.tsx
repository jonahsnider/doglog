// One built-in widget without its pane: bindings and options come from the extension's props instead of a dashboard.
import * as stylex from '@stylexjs/stylex';
import { useSelector } from '@tanstack/react-store';
import { type ReactNode, Suspense, use, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'; // oxlint-disable studio/no-manual-memo -- Widgets keep their plots while their bindings stay the same
import { DashboardLockedContext } from '@/dashboards/lock-ui';
import { DashboardIdContext } from '@/dashboards/panes';
import { type Entry, useDataSnapshot, useVisibleEntries, type VisibleEntries } from '@/data/data-store';
import { findShownEntry } from '@/data/computed-entry';
import { type Source, sourceData, sourceId, useSources, visibleSources } from '@/data/source-store';
import { type WidgetBindings, WidgetBindingsContext } from '@/entries/drag';
import { shortSourceLabel } from '@/sidebar/source-labels';
import type { FieldEvent } from '../../../../../packages/extension-sdk/src/protocol';
import { createFieldOverlays, fieldOverlayKey, fieldShape } from '@/extensions/field-overlays';
import { extensionSeasons } from '@/widgets/field/seasons';
import { fieldRoleChoices } from '@/widgets/field/game-pieces';
import { NoEntries, WidgetLoading } from '@/widgets/widget-empty';
import { useLastRobot } from '@/three/robot-projects';
import { useRobotParts } from '@/three/robot-parts-store';
import { WidgetErrorBoundary } from '@/widgets/widget-error-boundary';
import type { PaneNode, Widget } from '@doglog/dashboards/panes/layout';
import {
	type Binding,
	type BindingSource,
	resolveWidgetBindings,
	widgetBindings,
} from '@doglog/dashboards/widgets/bindings';
import * as z from 'zod';
import { optionValues } from '@doglog/dashboards/widgets/options';
import { ownExtension, seasonId } from './extensions';
import { loadWidget } from './widgets';
import type { BoundEntry, RendererProps } from '../../../../../packages/extension-sdk/src/renderer';

type WidgetHostProps = RendererProps['widget'];

const styles = stylex.create({
	scroller: { position: 'relative', height: '100%', overflow: 'auto' },
});

function useSourcesForBindings() {
	const sources = useSources();
	const visible = useMemo(() => visibleSources(sources), [sources]);
	const entries = useVisibleEntries();
	return useMemo(() => bindingSources(visible, entries), [visible, entries]);
}

function bindingSources(visible: readonly Source[], entries: VisibleEntries): BindingSource<Entry>[] {
	return visible.flatMap((source, index) => {
		const data = sourceData(source);
		const map = entries.find((other) => other.data === data)?.map;
		const id = sourceId(source);
		return map
			? [
					{
						id,
						// Unlike a dashboard's pins, extensions pick an open source
						name: id,
						index,
						label: visible.length > 1 ? shortSourceLabel(source) : id,
						labeled: visible.length > 1,
						entryNamed: (name: string) => findShownEntry(map, name),
					},
				]
			: [];
	});
}

/** Widgets with a robot option, which start with the robot picked last like new ones on a dashboard */
const drawsRobot = new Set(['field', 'robot', 'swerve']);
const noOptions: Readonly<Record<string, string>> = {};
const unavailable = () => undefined;

const shapesSchema = z.array(fieldShape);

/** Draws an embedded field's shapes as an overlay only it shows, and returns its Field overlays option */
function useShapes(
	id: string,
	owner: string,
	{ shapes, onShapeClick, onFieldClick, onShapeDrag }: WidgetHostProps,
): string | undefined {
	const send = useEffectEvent((event: FieldEvent) => {
		if (event.type === 'fieldOverlayDrag') {
			const { id: shapeId, x, y, phase } = event.drag;
			onShapeDrag?.({ id: shapeId, x, y, phase });
		} else {
			const { x, y } = event.click;
			if (event.type === 'fieldClick') {
				onFieldClick?.({ x, y });
			} else {
				onShapeClick?.(event.click.id, { x, y });
			}
		}
	});
	// Extensions usually write shapes inline, so compare what they say
	const key = shapes && JSON.stringify(shapes);
	// Kept while the shapes change, so each one stays mounted, ex. a model that moves during playback
	const overlays = useRef<ReturnType<typeof createFieldOverlays>>(undefined);
	useEffect(() => {
		const created = createFieldOverlays(owner, (event) => send(event));
		overlays.current = created;
		return created.dispose;
	}, [owner]);
	useEffect(() => {
		const parsed = shapesSchema.safeParse(key === undefined ? [] : JSON.parse(key));
		if (!parsed.success) {
			// oxlint-disable-next-line no-console -- The SDK sends it to Studio's diagnostics
			console.error(`Invalid field shapes: ${z.prettifyError(parsed.error)}`);
		}
		overlays.current!.set(id, parsed.data ?? []);
		// oxlint-disable-next-line react/exhaustive-effect-dependencies -- A new owner starts with no shapes, so set them again
	}, [id, owner, key]);
	return key === undefined ? undefined : JSON.stringify([fieldOverlayKey(owner, id)]);
}

function LoadedWidget({
	id,
	widget: widgetId,
	entries,
	options = noOptions,
	onOptionsChange,
	...drawn
}: WidgetHostProps & { id: string }) {
	const owner = useSelector(ownExtension) ?? '';
	const seasons = useSelector(extensionSeasons);
	const overlays = useShapes(id, owner, { widget: widgetId, ...drawn });
	const type = use(loadWidget(widgetId));
	const lastRobot = useLastRobot();
	const robotParts = useRobotParts();
	const sources = useSourcesForBindings();
	// Changes made in the widget last until the extension changes the same prop
	const [picked, setPicked] = useState({ from: options, options: noOptions });
	const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
	const optionsKey = JSON.stringify(options);
	const current = JSON.stringify(picked.from) === optionsKey ? picked.options : noOptions;
	// Extensions usually write entries inline, so compare what they say
	const entriesKey = JSON.stringify(entries ?? type.defaultEntryNames?.map((name): BoundEntry => ({ name })) ?? []);
	const currentKey = JSON.stringify({
		...(lastRobot !== undefined && drawsRobot.has(widgetId) && { robot: lastRobot }),
		...options,
		...current,
		...(widgetId === 'field' &&
			options['season'] !== undefined && { season: seasonId(options['season'], owner, seasons) }),
		...(overlays !== undefined && { overlays }),
	});
	const saved = useMemo((): Widget => {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Made from entries above
		const bound = JSON.parse(entriesKey) as BoundEntry[];
		// oxlint-disable-next-line oxc/no-map-spread -- Copies what the memo parsed
		const bindings = bound.map(({ source, hidden = false, ghost, ...entry }, index): Binding => {
			// A colon separates the binding listed for a robot's part from its robot's, see `listedOwner()`
			const bindingId = `${index}-${entry.name.replaceAll(':', '-')}`;
			return {
				...entry,
				id: bindingId,
				...(source !== undefined && { pin: source }),
				...(ghost === true && { ghost }),
				...(hidden && { hidden }),
			};
		});
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Made from options above
		const merged = JSON.parse(currentKey) as Record<string, string>;
		return { type: type.id, config: { bindings, options: merged } };
	}, [type, entriesKey, currentKey]);
	const resolved = useMemo(() => {
		// oxlint-disable-next-line oxc/no-map-spread -- Bindings can be shared
		const shown = widgetBindings(saved, robotParts).map((binding): Binding => {
			if (!toggled.has(binding.id)) {
				return binding;
			}
			const { hidden, ...others } = binding;
			return hidden ? others : { ...others, hidden: true };
		});
		return resolveWidgetBindings(type, saved, shown, unavailable, sources, robotParts);
	}, [type, saved, robotParts, toggled, sources]);
	const values = useDataSnapshot(() => optionValues(type, saved, resolved));
	const bindings = useMemo(
		() =>
			type.id === 'field'
				? resolved.map((binding) => ({ ...binding, roles: fieldRoleChoices(binding, values['season']) }))
				: resolved,
		[type, resolved, values],
	);
	const setOption = (option: string, value: string | undefined) => {
		const others = Object.entries(current).filter(([other]) => other !== option);
		const next = Object.fromEntries(value === undefined ? others : [...others, [option, value]]);
		setPicked({ from: options, options: next });
		onOptionsChange?.({ ...options, ...next });
	};
	// Legends can hide entries, but the extension decides which ones there are
	const context: WidgetBindings = {
		widgetType: type.id,
		paneId: id,
		bindings,
		locked: true,
		editing: false,
		remove: unavailable,
		setRole: unavailable,
		setGhost: unavailable,
		connect: unavailable,
		disconnect: unavailable,
		setColor: unavailable,
		setRobot: unavailable,
		setCamera: unavailable,
		toggleHidden: (bindingId) =>
			setToggled((before) => {
				const next = new Set(before);
				if (!next.delete(bindingId)) {
					next.add(bindingId);
				}
				return next;
			}),
	};
	const layout: PaneNode = { kind: 'pane', id, widget: saved };
	return (
		<WidgetBindingsContext value={context}>
			<WidgetErrorBoundary resetKey={saved}>
				{type.rendersEmpty === true || bindings.length > 0 ? (
					<type.component bindings={bindings} options={values} setOption={setOption} layout={layout} paneId={id} />
				) : (
					<NoEntries leds={type.id === 'leds'} />
				)}
			</WidgetErrorBoundary>
		</WidgetBindingsContext>
	);
}

export function WidgetHost(props: WidgetHostProps & { id: string }): ReactNode {
	return (
		<div {...stylex.props(styles.scroller)} inert={props.interactive === false}>
			<WidgetErrorBoundary resetKey={props.widget}>
				<Suspense fallback={<WidgetLoading label="Loading widget" hasVisibleLabel={false} />}>
					<DashboardIdContext value={props.id}>
						<DashboardLockedContext value={false}>
							<LoadedWidget key={props.widget} {...props} />
						</DashboardLockedContext>
					</DashboardIdContext>
				</Suspense>
			</WidgetErrorBoundary>
		</div>
	);
}

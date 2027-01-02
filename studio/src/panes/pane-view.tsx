// oxlint-disable max-lines -- A pane's surface, header, and menu share its state and actions
import { commandMenu } from '@/extensions/commands';
import { EntryName } from '@/entries/entry-name';
import { Card } from '@astryxdesign/core/Card';
import { Text } from '@astryxdesign/core/Text';
import {
	borderVars,
	colorVars,
	durationVars,
	easeVars,
	radiusVars,
	shadowVars,
	spacingVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import { Toolbar } from '@astryxdesign/core/Toolbar';
import * as stylex from '@stylexjs/stylex';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import BlocksIcon from 'lucide-react/icons/blocks';
import { useLastEntryType, rememberEntryTypes } from '@/widgets/entry-types';
import { WidgetEmpty } from '@/widgets/widget-empty';
import { embedded } from '@/embed/mode';
import CheckIcon from 'lucide-react/icons/check';
import XIcon from 'lucide-react/icons/x';
import { Activity, type ReactNode, use, useMemo, useState, useRef, useEffect, useLayoutEffect } from 'react'; // oxlint-disable studio/no-manual-memo -- React Compiler doesn't memoize `bindings` or `options` on its own
// react-doctor-disable-next-line react-doctor/no-flush-sync -- A pane's tooltips and entry dragging attach before the pointer reaches them
import { flushSync } from 'react-dom';
import { effects } from '../effects.stylex';
import { AddWidgetPrompt, LockedPanePrompt } from '@/panes/add-widget-prompt';
import { AppContextMenu, type MenuCheckbox, type MenuEntry, type MenuPoint } from '@/components/app-context-menu';
import { WidgetButtons } from '@/panes/widget-buttons';
import { PaneButton } from '@/panes/pane-button';
import { PaneInteractedContext, PaneMenuOpenContext } from '@/panes/pane-interaction';
import { PaneTitle } from '@/panes/pane-title';
import { PaneLayoutButtons } from '@/panes/pane-layout-buttons';
import { layoutMenuItems } from '@/panes/split-menu';
import { PaneDropIndicator } from '@/panes/pane-drop-indicator';
import { WidgetView } from '@/panes/widget-view';
import { fieldRoleChoices } from '@/widgets/field/game-pieces';
import { useBindingSources } from '@/widgets/source-entries';
import { useRobotParts } from '@/three/robot-parts-store';
import { shortcuts } from '@/commands/commands';
import { lockDashboards } from '@/dashboards/dashboards';
import { allowedSplits, closeDashboardPane, splitDashboardPane, toggleZoom, updateLayout } from '@/dashboards/panes';
import { DashboardLockedContext } from '@/dashboards/lock-ui';
import { focusPane, hoveredPaneIdStore } from '@/dashboards/pane-state';
import { canCapture, copyImage } from '@/desktop/capture';
import { useVideoExport } from '@/desktop/video-export';
import { dragRegion } from '@/desktop/title-bar';
import { focusEditingPane, revealEntry, startEditing, useEditingPane } from '@/entries/editing';
import { browseNativeEntries, canBrowseNativeEntries } from '@/entries/native-browser';
import { useEditableDashboards, useEmbedParts } from '@/embed/options';
import { getEntry, getVisibleEntry, useDataSnapshot } from '@/data/data-store';
import {
	bindingLabel,
	changeWidgetType,
	createWidget,
	type Binding,
	removeBinding,
	resolveWidgetBindings,
	restorableBindings,
	restoreBinding,
	widgetBindings,
} from '@doglog/dashboards/widgets/bindings';
import { isIOSDevice, useMobileLayout } from '@/lib/mobile-layout';
import { usePaneDrag } from '@/panes/drag';
import { usePaneSwipeArea } from '@/panes/pane-swipe';
import { bindingMenuItems } from '@/panes/binding-menu';
import { widgetMenuItems } from '@/panes/widget-menu';
import {
	firstPane,
	type Pane,
	type PaneNode,
	setPaneWidget,
	type SplitDirection,
} from '@doglog/dashboards/panes/layout';
import { findWidgetType, useWidgetTypes } from '@/widgets/registry';
import { PanePresence } from '@/sharing/presence-avatars';
import { initialOptions, optionValues } from '@doglog/dashboards/widgets/options';
import type { WidgetBinding, WidgetType } from '@/widgets/widget-type';
import { bindsEntries, type OptionValues, widgetTitle } from '@doglog/dashboards/widgets/widget-definition';
import './pane-view.css';

export type PaneNodeProps = {
	dashboardId: string;
	dashboardLayout: PaneNode;
	focusedPaneId: string;
	/** The pane filling the dashboard while the others are hidden */
	zoomedPaneId: string | undefined;
	/** The pane zooming in or out, which resizes over the dashboard beneath the others as they slide, see `useZoomAnimation()` */
	zoomFillingPaneId: string | undefined;
};

// Widgets mark the elements that show a binding, ex. a table row
const bindingIdAt = (target: EventTarget) =>
	target instanceof Element ? target.closest<HTMLElement>('[data-binding-id]')?.dataset['bindingId'] : undefined;

const styles = stylex.create({
	// The pane and the menu wrapping it fill its place in the layout
	fill: { width: '100%', height: '100%' },
	dropArea: { position: 'relative' },
	pane: {
		position: 'relative',
		display: 'flex',
		flexDirection: 'column',
		// `PhonePanes` makes panes fill the screen's width instead
		paddingInline: 'var(--pane-padding-inline)',
		// Corners, background, and shadow match pages instead of Card's own, `PhonePanes` removes the border and corners
		borderWidth: `var(--pane-border-width, ${borderVars['--border-width']})`,
		borderRadius: `var(--pane-radius, ${radiusVars['--radius-element']})`,
		backgroundColor: colorVars['--color-background-surface'],
		boxShadow: `var(--pane-shadow, ${shadowVars['--shadow-low']})`,
		transition: `opacity ${durationVars['--duration-fast']} ${easeVars['--ease-standard']}`,
	},
	dragged: { opacity: effects.dimmedOpacity },
	header: {
		position: 'relative',
		display: 'flex',
		flexShrink: 0,
		alignItems: 'center',
		gap: spacingVars['--spacing-0-5'],
		height: 36,
		paddingInline: spacingVars['--spacing-2'],
		transition: `background-color ${durationVars['--duration-fast']} ${easeVars['--ease-standard']}`,
	},
	nativeHeader: (height: number) => ({ flexShrink: 0, height }),
	// Marks the widget whose entries the entry browser is editing
	editing: { backgroundColor: `color-mix(in srgb, ${colorVars['--color-accent']} 12%, transparent)` },
	title: { display: 'flex', flex: 1, minWidth: 0 },
	// The pane header has its own padding, the toolbar's Section pads an inner element with this
	controls: { flexShrink: 0, '--astryx-section-padding-inline': '0px' },
	content: { flex: 1, minHeight: 0 },
	unknown: { padding: spacingVars['--spacing-3'] },
});

/** Whether the pane is in the dashboard's top left, where it's notched for the macOS title bar, see `app-sidebar.css` */
function topLeft(paneId: string, layout: PaneNode): '' | undefined {
	return paneId === firstPane(layout).id ? '' : undefined;
}

function useNoteEditing(widget: Pane['widget'], mobile: boolean) {
	const [noteEditor, setNoteEditor] = useState<HTMLTextAreaElement>();
	return {
		focus(target: EventTarget) {
			if (
				widget?.type === 'notepad' &&
				target instanceof HTMLTextAreaElement &&
				(mobile || matchMedia('(pointer: coarse)').matches)
			) {
				setNoteEditor(target);
			}
		},
		blur(next: Element | null) {
			if (noteEditor && !next?.closest('[data-finish-note]')) {
				setNoteEditor(undefined);
			}
		},
		done: noteEditor ? (
			<IconButton
				data-finish-note=""
				label="Done"
				variant="ghost"
				icon={<Icon icon={CheckIcon} size="sm" />}
				onMouseDown={(event) => event.preventDefault()}
				onClick={() => {
					noteEditor.blur();
					setNoteEditor(undefined);
				}}
			/>
		) : undefined,
	};
}

function PaneToolbar({
	mobile,
	focused,
	done,
	children,
}: {
	mobile: boolean;
	focused: boolean;
	done: ReactNode;
	children: ReactNode;
}) {
	return (
		<Toolbar
			label="Pane controls"
			size="sm"
			gap={0.5}
			xstyle={styles.controls}
			className={!mobile && !focused ? 'capture-hidden pane-controls-on-interaction' : 'capture-hidden'}
			endContent={done ?? children}
		/>
	);
}

const nativeLayout = import.meta.env.VITE_DOGLOG_IOS_RENDERER === '1';

function paneControls(dashboardLocked: boolean, closable: boolean, mobile: boolean) {
	const locked = dashboardLocked || nativeLayout;
	return {
		locked,
		closable: closable && !locked,
		// Dragging the header switches panes in the phone layout.
		movable: !locked && !mobile,
	};
}

/** Native apps draw their own header here when panes are shown together, as tall as their buttons */
function NativeHeaderSpace({ nativePhone, layout }: { nativePhone: boolean; layout: PaneNode }) {
	return nativePhone || layout.kind === 'pane' ? null : (
		<div {...stylex.props(styles.nativeHeader(isIOSDevice() ? 44 : 48))} />
	);
}

export function PaneView({
	dashboardId,
	dashboardLayout,
	focusedPaneId,
	zoomedPaneId,
	zoomFillingPaneId,
	pane,
	nativePhone,
	closable: closableHere,
}: PaneNodeProps & { pane: Pane; nativePhone: boolean; closable: boolean }) {
	const { entryBrowser } = useEmbedParts();
	const editable = useEditableDashboards();
	const dashboardLocked = use(DashboardLockedContext);
	const mobile = useMobileLayout();
	const { locked, closable, movable } = paneControls(dashboardLocked, closableHere, mobile);
	const allowed = allowedSplits(dashboardLayout, pane.id, locked);
	const update = (operation: (layout: PaneNode) => PaneNode) => updateLayout(dashboardId, operation);
	const { widget } = pane;
	const widgetTypes = useWidgetTypes();
	const type = widget && findWidgetType(widgetTypes, widget.type);
	const robotParts = useRobotParts();
	const savedBindings = useMemo(() => widgetBindings(widget, robotParts), [widget, robotParts]);
	const sources = useBindingSources(savedBindings);
	const lastEntryType = useLastEntryType(sources.length === 0);
	const resolved = useMemo(
		() =>
			type
				? resolveWidgetBindings(type, widget, savedBindings, () => undefined, sources, robotParts, lastEntryType)
				: [],
		[sources, type, savedBindings, widget, robotParts, lastEntryType],
	);
	useEffect(() => rememberEntryTypes(resolved, sources), [resolved, sources]);
	const options = useDataSnapshot<OptionValues>(() => (type ? optionValues(type, widget, resolved, mobile) : {}));
	const bindings = useMemo(
		() =>
			type?.id === 'field'
				? resolved.map((binding) => ({ ...binding, roles: fieldRoleChoices(binding, options['season']) }))
				: resolved,
		[type, resolved, options],
	);
	/** The bindings when the menu opened, so the ones removed from it stay listed and can be restored */
	const [menuBindings, setMenuBindings] = useState<Binding[]>();
	const onMenuOpenChange = (open: boolean) => setMenuBindings(open ? restorableBindings(widget, bindings) : undefined);
	const header = usePaneSwipeArea();
	const { dragRef, isDragging, dropRef, isDropTarget } = usePaneDrag(dashboardId, pane, movable);
	const exporting = useVideoExport() !== undefined;
	const setWidget = (newType: WidgetType) =>
		update((layout) =>
			setPaneWidget(layout, pane.id, createWidget(newType, undefined, initialOptions(newType, layout))),
		);
	const changeWidget = (newType: WidgetType) =>
		update((layout) => changeWidgetType(layout, pane.id, newType, getEntry));
	const split = (direction: SplitDirection) => splitDashboardPane(dashboardId, pane.id, direction);
	const close = () => closeDashboardPane(dashboardId, pane.id);
	const focused = pane.id === focusedPaneId;
	const zoomed = pane.id === zoomedPaneId;
	const zoom = () => toggleZoom(dashboardId, pane.id);
	const editing = useEditingPane(dashboardId, pane.id);
	const focus = (target: EventTarget) => {
		focusPane(dashboardId, pane.id);
		focusEditingPane(dashboardId, pane.id, type !== undefined && bindsEntries(type), target);
	};
	const remove = (bindingId: string) => update((layout) => removeBinding(layout, pane.id, bindingId));
	const note = useNoteEditing(widget, mobile);
	// Without hover, the pane can be used before anything else in it is, so it's ready right away, see `PaneInteractedContext`
	const [interacted, setInteracted] = useState(() => matchMedia('(hover: none)').matches);

	const menuItems = (target: Element, point?: MenuPoint): MenuEntry[] => {
		const targetId = bindingIdAt(target);
		const targetBinding = bindings.find((binding) => binding.id === targetId);
		const captureTarget = STUDIO_DESKTOP && canCapture && widget ? target.closest('[data-pane-id]') : null;
		const listed = menuBindings ?? restorableBindings(widget, bindings);
		const listedLabels = type
			? resolveWidgetBindings(type, widget, listed, () => undefined, sources, robotParts, lastEntryType).map((b) =>
					bindingLabel(b),
				)
			: [];
		const boundIds = new Set(bindings.map((binding) => binding.id));
		const { actions = [], contextual: local = [] } = widgetMenuItems(pane.id, targetBinding, target, point);
		const contextual = widget
			? [...local, ...commandMenu({ type: 'widget', dashboardId, paneId: pane.id, widgetType: widget.type })]
			: local;
		const reveal: MenuEntry[] = [];
		const canReveal = nativeLayout ? canBrowseNativeEntries() : entryBrowser;
		if (canReveal && targetBinding && getVisibleEntry(targetBinding.name)) {
			const { name } = targetBinding;
			reveal.push({
				label: 'Show in entry browser',
				onSelect: () => {
					if (nativeLayout) {
						browseNativeEntries(pane.id, name);
					} else if (dashboardLocked) {
						revealEntry(name);
					} else {
						startEditing(dashboardId, pane.id, name);
					}
				},
			});
		}
		const entryItem: MenuEntry =
			targetBinding === undefined
				? {
						label: 'Entries',
						disabled: listed.length === 0,
						items: listed.map((binding, index): MenuCheckbox => ({
							label: listedLabels[index]!,
							displayLabel: <EntryName name={listedLabels[index]!} />,
							checked: boundIds.has(binding.id),
							onCheckedChange: (checked) =>
								checked ? update((layout) => restoreBinding(layout, pane.id, binding, listed)) : remove(binding.id),
						})),
					}
				: {
						label: `Remove ${bindingLabel(targetBinding)}`,
						displayLabel: (
							<>
								Remove <EntryName name={bindingLabel(targetBinding)} />
							</>
						),
						onSelect: () => remove(targetBinding.id),
					};
		const bindingItems = targetBinding ? bindingMenuItems(dashboardId, pane, bindings, targetBinding, target) : [];
		if (nativeLayout) {
			// The native toolbar has the commands for the pane itself
			return dashboardLocked
				? [...actions, ...reveal, ...contextual]
				: [...actions, ...(listed.length > 0 ? [entryItem] : []), ...reveal, ...bindingItems, ...contextual];
		}
		const capture: MenuEntry[] = captureTarget
			? [{ label: 'Copy image', onSelect: () => void copyImage(captureTarget) }]
			: [];
		if (locked) {
			const items: MenuEntry[] = [
				...layoutMenuItems(allowed, split, { zoomed, canZoom: dashboardLayout.kind === 'split', onZoom: zoom }),
				...actions,
				...reveal,
				...contextual,
				...capture,
			];
			if (editable) {
				items.push('separator', { label: 'Unlock dashboard', onSelect: () => lockDashboards([dashboardId], false) });
			}
			return items;
		}
		return [
			...layoutMenuItems(allowed, split, { zoomed, canZoom: dashboardLayout.kind === 'split', onZoom: zoom }),
			'separator',
			{
				label: widget === undefined ? 'Add widget' : 'Change widget',
				disabled: locked,
				items: widgetTypes.map((other) => ({
					label: other.name,
					accessKey: other.hotkey,
					disabled: other === type,
					onSelect: () => (widget === undefined ? setWidget(other) : changeWidget(other)),
				})),
			},
			...actions,
			{
				label: 'Edit entries',
				shortcut: shortcuts.editEntries,
				disabled: !type || !bindsEntries(type),
				onSelect: () => startEditing(dashboardId, pane.id),
			},
			...(targetBinding ? ['separator' as const] : []),
			entryItem,
			...reveal,
			...bindingItems,
			...contextual,
			...capture,
			'separator',
			{ label: 'Close', accessKey: 'Backspace', shortcut: shortcuts.close, disabled: !closable, onSelect: close },
		];
	};

	const widgetButtons = type && (
		<WidgetButtons
			dashboardId={dashboardId}
			paneId={pane.id}
			type={type}
			widget={widget}
			bindings={bindings}
			editing={editing}
		/>
	);
	return (
		<AppContextMenu
			items={menuItems}
			label="Pane actions"
			disabled={exporting}
			onOpenChange={onMenuOpenChange}
			triggerXstyle={[styles.fill, styles.dropArea]}
		>
			<Card
				ref={dropRef}
				padding={0}
				xstyle={[styles.fill, styles.pane, isDragging && styles.dragged]}
				// Lets `addDashboardWidget()` pick a split direction from the pane's size
				data-pane-id={pane.id}
				data-title-bar-notch={topLeft(pane.id, dashboardLayout)}
				data-zoom-filling={pane.id === zoomFillingPaneId || undefined}
				// Capturing, so clicks that widgets handle themselves still focus the pane, right-clicks included
				onPointerDownCapture={(event) => focus(event.target)}
				onFocusCapture={(event) => {
					setInteracted(true);
					note.focus(event.target);
					focus(event.target);
				}}
				onBlurCapture={(event) => note.blur(event.relatedTarget)}
				// Before the pointer reaches a button in the same move, which React would otherwise render after
				onPointerEnter={() => {
					hoveredPaneIdStore.set(pane.id);
					if (!interacted) {
						flushSync(() => setInteracted(true));
					}
				}}
				onPointerLeave={() => hoveredPaneIdStore.set(undefined)}
				// Middle-clicking a binding removes it
				onAuxClick={(event) => {
					const bindingId = event.button === 1 && !locked ? bindingIdAt(event.target) : undefined;
					if (bindingId !== undefined) {
						remove(bindingId);
					}
				}}
			>
				<PaneInteractedContext value={interacted}>
					{nativeLayout ? (
						<>
							<NativeHeaderSpace nativePhone={nativePhone} layout={dashboardLayout} />
							{widgetButtons}
						</>
					) : (
						<div
							ref={header}
							{...dragRegion}
							{...stylex.props(styles.header, editing && styles.editing)}
							data-pane-header
							data-title-bar-inset={topLeft(pane.id, dashboardLayout)}
							// Middle-clicking the header closes the pane, like a browser tab
							onAuxClick={(event) => {
								if (event.button === 1 && closable) {
									close();
								}
							}}
						>
							<span {...stylex.props(styles.title)}>
								<PaneTitle
									dragRef={dragRef}
									movable={movable}
									isDragging={isDragging}
									type={type}
									name={type ? widgetTitle(type, options) : widget?.type}
									onEdit={locked ? undefined : () => startEditing(dashboardId, pane.id)}
								/>
							</span>
							<PanePresence dashboardId={dashboardId} paneId={pane.id} />
							<PaneToolbar mobile={mobile} focused={focused} done={note.done}>
								{widgetButtons}
								<PaneLayoutButtons
									splittable={allowed.splittable}
									canSplitRight={allowed.splitRight}
									canSplitDown={allowed.splitDown}
									canZoom={dashboardLayout.kind === 'split'}
									zoomed={zoomed}
									onSplit={split}
									onZoom={zoom}
								/>
								{!locked && (
									<PaneButton
										label="Close pane"
										shortcut={shortcuts.close}
										disabled={!closable}
										onClick={close}
										icon={XIcon}
									/>
								)}
							</PaneToolbar>
						</div>
					)}
					<PaneContent paged={nativeLayout ? nativePhone : mobile} focused={focused} exporting={exporting}>
						<PaneMenuOpenContext value={menuBindings !== undefined}>
							<PaneBody
								dashboardId={dashboardId}
								pane={pane}
								type={type}
								bindings={bindings}
								options={options}
								focused={focused}
								locked={locked}
								onAdd={setWidget}
							/>
						</PaneMenuOpenContext>
					</PaneContent>
				</PaneInteractedContext>
			</Card>
			{/* Beside the pane, so it isn't cut by the notch for the macOS title bar */}
			{isDropTarget && <PaneDropIndicator layout={dashboardLayout} paneId={pane.id} />}
		</AppContextMenu>
	);
}

function PaneContent({
	paged,
	focused,
	exporting,
	children,
}: {
	paged: boolean;
	focused: boolean;
	exporting: boolean;
	children: ReactNode;
}) {
	const content = useRef<HTMLDivElement>(null);
	// Wait for the first visit. After that, hiding pauses effects and 3D rendering without resetting the camera.
	const [mode, setMode] = useState<'visible' | 'hidden' | undefined>(!paged || focused ? 'visible' : undefined);
	const showAll = !paged || exporting;
	if (showAll && mode !== 'visible') {
		setMode('visible');
	}
	useLayoutEffect(() => {
		if (showAll) {
			return undefined;
		}
		// Adjacent panes touch the viewport edge even when none of their pixels are visible.
		const threshold = 0.0001;
		const observer = new IntersectionObserver(
			(entries) => {
				const entry = entries.at(-1);
				if (entry && entry.intersectionRatio >= threshold) {
					setMode('visible');
				} else {
					setMode((previous) => (previous === undefined ? undefined : 'hidden'));
				}
			},
			{ threshold },
		);
		observer.observe(content.current!);
		return () => observer.disconnect();
	}, [showAll]);

	// Keep the container sized even without a widget, including during sidebar animations.
	return (
		<div ref={content} data-pane-content="" {...stylex.props(styles.content)}>
			{mode && <Activity mode={mode}>{children}</Activity>}
		</div>
	);
}

/** What a pane shows under its header: its widget, or a prompt to add one */
function PaneBody({
	dashboardId,
	pane,
	type,
	bindings,
	options,
	focused,
	locked,
	onAdd,
}: {
	dashboardId: string;
	pane: Pane;
	type: WidgetType | undefined;
	bindings: readonly WidgetBinding[];
	options: OptionValues;
	focused: boolean;
	locked: boolean;
	onAdd: (type: WidgetType) => void;
}) {
	if (pane.widget === undefined) {
		return locked ? (
			<LockedPanePrompt dashboardId={dashboardId} />
		) : (
			<AddWidgetPrompt paneId={pane.id} onAdd={onAdd} focused={focused} />
		);
	}
	if (!type) {
		if (pane.widget.type.includes('/')) {
			const [extension, widget] = pane.widget.type.split('/');
			return (
				<WidgetEmpty
					icon={<Icon icon={BlocksIcon} />}
					title="Widget unavailable"
					description={
						embedded || import.meta.env.VITE_DOGLOG_IOS_RENDERER === '1'
							? 'Open this dashboard in Studio on the web or desktop to use extensions.'
							: `Install or enable ${extension} to show ${widget}. Your settings and entries are saved.`
					}
				/>
			);
		}
		return (
			<Text as="p" color="secondary" xstyle={styles.unknown}>
				Unknown widget type {pane.widget.type}.
			</Text>
		);
	}
	return <WidgetView dashboardId={dashboardId} paneId={pane.id} type={type} bindings={bindings} options={options} />;
}

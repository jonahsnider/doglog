import { useDroppable } from '@dnd-kit/react';
import { durationVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import ListPlusIcon from 'lucide-react/icons/list-plus';
import TriangleAlertIcon from 'lucide-react/icons/triangle-exclamation-point';
import { Component, type ReactNode, Suspense, use, useState } from 'react';
import { shortcuts } from '@/commands/shortcuts';
import { InlineShortcut } from '@/components/shortcut';
import { Button } from '@astryxdesign/core/Button';
import {
	connectBindings,
	disconnectBindings,
	removeBinding,
	setBindingPick,
	setBindingRole,
	toggleBindingHidden,
} from '@doglog/dashboards/widgets/bindings';
import { DashboardIdContext, DashboardLayoutContext, updateLayout, WidgetBodiesShownContext } from '@/dashboards/panes';
import { DashboardLockedContext } from '@/dashboards/lock-ui';
import { type EntryDropData, entryDragType, type WidgetBindings, WidgetBindingsContext } from '@/entries/drag';
import { startEditing, useEditingPane } from '@/entries/editing';
import { DropFeedback } from '@/panes/drop-feedback';
import { GraphControls } from '@/widgets/graph/graph-controls';
import { WidgetEmpty, WidgetLoading } from '@/widgets/widget-empty';
import { rememberRobot } from '@/three/robot-projects';
import { setWidgetOption } from '@doglog/dashboards/widgets/options';
import type { WidgetBinding, WidgetType } from '@/widgets/widget-type';
import type { OptionValues } from '@doglog/dashboards/widgets/widget-definition';

const fadeIn = stylex.keyframes({ from: { opacity: 0 } });

const styles = stylex.create({
	view: { position: 'relative', height: '100%' },
	scroller: { height: '100%', overflow: 'auto' },
	// Like the app fading in over the app shell
	fadeIn: {
		animationName: fadeIn,
		animationDuration: `calc(${durationVars['--duration-fast-min']} * var(--motion-scale))`,
		animationTimingFunction: 'ease-out',
	},
});

/** Renders a widget with its bindings, handles the shared "no entries" state, and shows where dragged entries will be dropped */
export function WidgetView({
	dashboardId,
	paneId,
	type,
	bindings,
	options,
}: {
	dashboardId: string;
	paneId: string;
	type: WidgetType;
	bindings: readonly WidgetBinding[];
	options: OptionValues;
}) {
	const dashboardLayout = use(DashboardLayoutContext);
	const locked = use(DashboardLockedContext);
	const bodiesShown = use(WidgetBodiesShownContext);
	// Widgets filled in after their dashboard's panes fade in, rather than appearing at once
	const [staged] = useState(!bodiesShown);
	// Accepts every entry so rejected ones can explain why they can't be dropped. Entries from this widget are reordered by dropping them on each other instead.
	const { ref } = useDroppable<EntryDropData>({
		id: paneId,
		accept: (draggable) => draggable.type === entryDragType && draggable.data['paneId'] !== paneId,
		data: { paneId },
		disabled: locked,
	});
	const widgetBindings: WidgetBindings = {
		paneId,
		bindings,
		locked,
		editing: useEditingPane(dashboardId, paneId),
		remove: (id) => updateLayout(dashboardId, (layout) => removeBinding(layout, paneId, id)),
		setRole: (bindingId, role) =>
			updateLayout(dashboardId, (layout) => setBindingRole(layout, paneId, bindingId, role)),
		connect: (sourceId, targetId) =>
			updateLayout(dashboardId, (layout) => connectBindings(layout, paneId, sourceId, targetId)),
		disconnect: (sourceId, targetId) =>
			updateLayout(dashboardId, (layout) => disconnectBindings(layout, paneId, sourceId, targetId)),
		toggleHidden: (bindingId) => updateLayout(dashboardId, (layout) => toggleBindingHidden(layout, paneId, bindingId)),
		setColor: (bindingId, color) =>
			updateLayout(dashboardId, (layout) => setBindingPick(layout, paneId, bindingId, 'color', color)),
		setRobot: (bindingId, robot) => {
			if (robot !== undefined) {
				rememberRobot(robot);
			}
			updateLayout(dashboardId, (layout) => setBindingPick(layout, paneId, bindingId, 'robot', robot));
		},
		setCamera: (bindingId, camera) =>
			updateLayout(dashboardId, (layout) => setBindingPick(layout, paneId, bindingId, 'camera', camera)),
	};
	const setOption = (id: string, value: string | undefined) =>
		updateLayout(dashboardId, (layout) => setWidgetOption(layout, paneId, id, value));
	const widget = (
		<type.component
			bindings={bindings}
			options={options}
			setOption={setOption}
			layout={dashboardLayout}
			paneId={paneId}
		/>
	);

	let content: ReactNode;
	if (!bodiesShown) {
		// Blank until the next frame, and captures wait for it
		content = <div data-capture-pending />;
	} else if (type.rendersEmpty === true || bindings.length > 0) {
		// Widgets show their own state without data, so they're already built when it arrives
		content = widget;
	} else {
		content = (
			<WidgetEmpty
				icon={<ListPlusIcon aria-hidden />}
				title="No entries"
				// oxlint-disable-next-line no-warning-comments -- Track the prerelease color formats
				// TODO: Mention color structs here once they ship.
				description={
					locked
						? 'Unlock the dashboard to add entries.'
						: type.id === 'leds'
							? 'Drag a string array here with one #RRGGBB color per LED.'
							: 'Drag entries here from the entry browser.'
				}
			>
				{!locked && (
					<Button
						label="Add entries"
						data-edit-entries
						className="capture-invisible"
						endContent={<InlineShortcut hotkey={shortcuts.editEntries} />}
						onClick={() => startEditing(dashboardId, paneId)}
					/>
				)}
				{type.id === 'graph' && <GraphControls />}
			</WidgetEmpty>
		);
	}

	return (
		<div ref={ref} {...stylex.props(styles.view)}>
			<WidgetBindingsContext value={widgetBindings}>
				<div {...stylex.props(styles.scroller, staged && bodiesShown && styles.fadeIn)}>
					{/* A widget that crashes only replaces itself, and tries again when its entries or options change */}
					<WidgetErrorBoundary resetKey={bindings}>
						<Suspense
							fallback={<WidgetLoading label={`Loading ${type.name}`} hasVisibleLabel={false} isCapturePending />}
						>
							<DashboardIdContext value={dashboardId}>{content}</DashboardIdContext>
						</Suspense>
					</WidgetErrorBoundary>
				</div>
			</WidgetBindingsContext>
			<DropFeedback paneId={paneId} type={type} bindings={bindings} />
		</div>
	);
}

type ErrorBoundaryState = { failed: boolean; resetKey: unknown };

/** Shows a fallback until the user tries again or `resetKey` changes */
class WidgetErrorBoundary extends Component<{ resetKey: unknown; children: ReactNode }, ErrorBoundaryState> {
	override state: ErrorBoundaryState = { failed: false, resetKey: this.props.resetKey };

	static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
		return { failed: true };
	}

	static getDerivedStateFromProps(props: { resetKey: unknown }, state: ErrorBoundaryState): ErrorBoundaryState | null {
		return props.resetKey === state.resetKey ? null : { failed: false, resetKey: props.resetKey };
	}

	override render() {
		if (!this.state.failed) {
			return this.props.children;
		}
		return (
			<WidgetEmpty icon={<TriangleAlertIcon />} title="Couldn’t display this widget">
				<Button label="Try again" onClick={() => this.setState({ failed: false })} />
			</WidgetEmpty>
		);
	}
}

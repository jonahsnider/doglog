import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Text';
import {
	colorVars,
	durationVars,
	easeVars,
	focusVars,
	radiusVars,
	spacingVars,
	textSizeVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import { useDroppable } from '@dnd-kit/react';
import * as stylex from '@stylexjs/stylex';
import { getHotkeyManager, useHotkeys } from '@tanstack/react-hotkeys';
import LockIcon from 'lucide-react/icons/lock';
import { useEffect } from 'react';
import { InlineShortcut } from '@/components/shortcut';
import { type EntryDropData, entryDragType } from '@/entries/drag';
import { lockDashboards } from '@/dashboards/dashboards';
import { DropFeedback } from '@/panes/drop-feedback';
import { usePaneSidebarSwipe } from '@/panes/use-pane-sidebar-swipe';
import { getWidgetType, widgetTypes } from '@/widgets/registry';
import type { WidgetType } from '@/widgets/widget-type';
import { WidgetEmpty } from '@/widgets/widget-empty';

// Short or narrow panes drop the icon backgrounds, narrow ones list the widgets in one column, and tiny ones also drop the title
const compact = '@container add-widget ((height < 30rem) or (width < 20rem))';
const narrow = '@container add-widget (width < 20rem)';
const tiny = '@container add-widget (height < 11rem)';

const styles = stylex.create({
	view: { position: 'relative', height: '100%' },
	prompt: {
		display: 'flex',
		flexDirection: 'column',
		alignItems: 'center',
		justifyContent: 'safe center',
		gap: spacingVars['--spacing-4'],
		height: '100%',
		overflow: 'auto',
		padding: spacingVars['--spacing-4'],
		containerType: 'size',
		containerName: 'add-widget',
	},
	title: {
		display: { default: null, [tiny]: 'none' },
	},
	grid: {
		display: 'grid',
		width: '100%',
		maxWidth: { default: '24rem', [narrow]: '14rem' },
		gridTemplateColumns: { default: 'repeat(2, minmax(0, 1fr))', [narrow]: 'minmax(0, 1fr)' },
		gap: spacingVars['--spacing-2'],
	},
	tile: {
		display: 'flex',
		alignItems: 'center',
		gap: { default: spacingVars['--spacing-3'], [compact]: spacingVars['--spacing-2'] },
		paddingBlock: spacingVars['--spacing-2'],
		paddingInlineEnd: spacingVars['--spacing-3'],
		paddingInlineStart: { default: spacingVars['--spacing-2'], [compact]: spacingVars['--spacing-3'] },
		cursor: 'pointer',
		color: {
			default: colorVars['--color-text-secondary'],
			':hover': { default: null, '@media (hover: hover)': colorVars['--color-text-primary'] },
		},
		fontSize: textSizeVars['--font-size-base'],
		textAlign: 'start',
		backgroundColor: colorVars['--color-background-card'],
		borderWidth: 1,
		borderStyle: 'solid',
		borderColor: {
			default: colorVars['--color-border'],
			':hover': { default: null, '@media (hover: hover)': colorVars['--color-border-emphasized'] },
		},
		borderRadius: radiusVars['--radius-container'],
		outlineWidth: { default: 0, ':focus-visible': focusVars['--focus-outline-width'] },
		outlineStyle: focusVars['--focus-outline-style'],
		outlineColor: focusVars['--focus-outline-color'],
		outlineOffset: focusVars['--focus-outline-offset'],
		transitionProperty: 'border-color, color',
		transitionDuration: durationVars['--duration-fast'],
		transitionTimingFunction: easeVars['--ease-standard'],
	},
	preview: {
		display: { default: 'flex', [compact]: 'contents' },
		flexShrink: 0,
		alignItems: 'center',
		justifyContent: 'center',
		width: spacingVars['--spacing-10'],
		height: spacingVars['--spacing-10'],
		backgroundColor: colorVars['--color-background-muted'],
		borderRadius: radiusVars['--radius-element'],
	},
	icon: {
		flexShrink: 0,
		width: { default: spacingVars['--spacing-6'], [compact]: spacingVars['--spacing-4'] },
		height: { default: spacingVars['--spacing-6'], [compact]: spacingVars['--spacing-4'] },
	},
	label: {
		display: 'flex',
		flex: 1,
		minWidth: 0,
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: spacingVars['--spacing-2'],
	},
});

/**
 * Shown in empty panes, its hotkeys only work while the pane is focused. Entries dropped on it show their default
 * widget, see `dropDashboardEntry()`.
 */
export function AddWidgetPrompt({
	paneId,
	onAdd,
	focused,
}: {
	paneId: string;
	onAdd: (type: WidgetType) => void;
	focused: boolean;
}) {
	const swipe = usePaneSidebarSwipe();
	const { ref } = useDroppable<EntryDropData>({
		id: paneId,
		accept: (draggable) => draggable.type === entryDragType,
		data: { paneId },
	});
	// Give the picker priority over timeline shortcuts like L to skip forward.
	useEffect(() => (focused ? getHotkeyManager().activateScope('widget-picker') : undefined), [focused]);
	useHotkeys(
		widgetTypes.flatMap((type) => (type.hotkey ? [{ hotkey: type.hotkey, callback: () => onAdd(type) }] : [])),
		{ enabled: focused, scope: 'widget-picker' },
	);

	return (
		<div ref={ref} {...stylex.props(styles.view)}>
			<div
				{...swipe}
				{...stylex.props(styles.prompt)}
				onDoubleClick={(event) => {
					// Double-clicking a widget tile shouldn't also add the default widget
					if (!(event.target instanceof Element && event.target.closest('button'))) {
						onAdd(getWidgetType('graph')!);
					}
				}}
			>
				<div {...stylex.props(styles.title)}>
					<Heading level={2}>Add widget</Heading>
				</div>
				<div {...stylex.props(styles.grid)}>
					{widgetTypes.map((type) => (
						<button
							key={type.id}
							type="button"
							aria-label={type.name}
							{...stylex.props(styles.tile)}
							onClick={() => onAdd(type)}
						>
							<span {...stylex.props(styles.preview)}>
								<type.icon {...stylex.props(styles.icon)} />
							</span>
							<span {...stylex.props(styles.label)}>
								<span>{type.name}</span>
								{type.hotkey && <InlineShortcut hotkey={type.hotkey} />}
							</span>
						</button>
					))}
				</div>
			</div>
			<DropFeedback paneId={paneId} />
		</div>
	);
}

/** Shown in empty panes of a locked dashboard instead of the Add widget prompt */
export function LockedPanePrompt({ dashboardId }: { dashboardId: string }) {
	return (
		<WidgetEmpty icon={<LockIcon aria-hidden />} title="Dashboard is locked" description="Unlock it to add a widget.">
			<Button label="Unlock" className="capture-invisible" onClick={() => lockDashboards([dashboardId], false)} />
		</WidgetEmpty>
	);
}

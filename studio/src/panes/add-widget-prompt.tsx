import { Button } from '@astryxdesign/core/Button';
import { ClickableCard } from '@astryxdesign/core/ClickableCard';
import { Heading } from '@astryxdesign/core/Text';
import { colorVars, radiusVars, spacingVars, textSizeVars } from '@astryxdesign/core/theme/tokens.stylex';
import { useDroppable } from '@dnd-kit/react';
import * as stylex from '@stylexjs/stylex';
import { getHotkeyManager, useHotkeys } from '@tanstack/react-hotkeys';
import LockIcon from 'lucide-react/icons/lock';
import { useEffect } from 'react';
import { FadingScrollArea } from '@/components/fading-scroll-area';
import { InlineShortcut } from '@/components/shortcut';
import { type EntryDropData, entryDragType } from '@/entries/drag';
import { useEditableDashboards } from '@/embed/options';
import { lockDashboards } from '@/dashboards/dashboards';
import { DropFeedback } from '@/panes/drop-feedback';
import { usePaneSidebarSwipe } from '@/panes/use-pane-sidebar-swipe';
import { getWidgetType, useWidgetTypes } from '@/widgets/registry';
import type { WidgetType } from '@/widgets/widget-type';
import { WidgetEmpty } from '@/widgets/widget-empty';

// These breakpoints include the grid's 1rem padding on each side.
const compact = '@container add-widget ((height < 32rem) or (width < 22rem))';
const tight = '@container add-widget (22rem <= width < 25rem)';
const narrow = '@container add-widget (width < 22rem)';
const tiny = '@container add-widget (height < 13rem)';

const styles = stylex.create({
	view: { position: 'relative', height: '100%' },
	viewport: { height: '100%', containerType: 'size', containerName: 'add-widget' },
	prompt: {
		display: 'flex',
		flexDirection: 'column',
		alignItems: 'center',
		justifyContent: 'safe center',
		gap: spacingVars['--spacing-4'],
		minHeight: '100%',
		padding: spacingVars['--spacing-4'],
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
		gap: {
			default: spacingVars['--spacing-3'],
			[compact]: spacingVars['--spacing-2'],
			[tight]: spacingVars['--spacing-2'],
		},
		paddingInlineEnd: { default: spacingVars['--spacing-3'], [tight]: spacingVars['--spacing-2'] },
		paddingInlineStart: { default: spacingVars['--spacing-2'], [compact]: spacingVars['--spacing-3'] },
		color: {
			default: colorVars['--color-text-secondary'],
			':hover': { default: null, '@media (hover: hover)': colorVars['--color-text-primary'] },
		},
		fontSize: textSizeVars['--font-size-base'],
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
		overflowWrap: 'anywhere',
		display: 'flex',
		flex: 1,
		minWidth: 0,
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: { default: spacingVars['--spacing-2'], [tight]: spacingVars['--spacing-1'] },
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
	const widgetTypes = useWidgetTypes();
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
			<FadingScrollArea
				{...swipe}
				label="Add widget"
				xstyle={styles.viewport}
				contentStyle={styles.prompt}
				onDoubleClick={() => onAdd(getWidgetType('graph')!)}
			>
				<div {...stylex.props(styles.title)}>
					<Heading level={2}>Add widget</Heading>
				</div>
				<div {...stylex.props(styles.grid)}>
					{widgetTypes.map((type) => (
						<ClickableCard
							key={type.id}
							padding={2}
							label={type.name}
							xstyle={styles.tile}
							onClick={() => onAdd(type)}
							// Only double-clicks outside the tiles add the default graph.
							onDoubleClick={(event) => event.stopPropagation()}
						>
							<span {...stylex.props(styles.preview)}>
								<type.icon {...stylex.props(styles.icon)} />
							</span>
							<span {...stylex.props(styles.label)}>
								<span title={type.description}>{type.name}</span>
								{type.hotkey && <InlineShortcut hotkey={type.hotkey} />}
							</span>
						</ClickableCard>
					))}
				</div>
			</FadingScrollArea>
			<DropFeedback paneId={paneId} />
		</div>
	);
}

/** Shown in empty panes of a locked dashboard instead of the Add widget prompt */
export function LockedPanePrompt({ dashboardId }: { dashboardId: string }) {
	if (!useEditableDashboards()) {
		return <WidgetEmpty icon={<LockIcon aria-hidden />} title="Empty pane" />;
	}
	return (
		<WidgetEmpty icon={<LockIcon aria-hidden />} title="Dashboard is locked" description="Unlock it to add a widget.">
			<Button label="Unlock" className="capture-invisible" onClick={() => lockDashboards([dashboardId], false)} />
		</WidgetEmpty>
	);
}

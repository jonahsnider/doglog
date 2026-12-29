import { CheckboxIndicator } from '@astryxdesign/core/Indicator';
import { colorVars, radiusVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import * as stylex from '@stylexjs/stylex';
import { useSelector } from '@tanstack/react-store';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useResizeObserver } from 'usehooks-ts';
import { AppActionMenu, AppContextMenu, type MenuEntry } from '@/components/app-context-menu';
import { TextMorph } from '@/components/text-morph';
import { type Source, solo, sourceId, toggleHidden } from '@/data/source';
import { getTimeRange, subscribeData } from '@/data/data-store';
import { highlightedSourceStore } from '@/data/source-store';
import { duration, reducesMotion } from '@/lib/motion';
import { useSourceSortable } from '@/sidebar/move-source';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { useSidebar } from '@/sidebar/sidebar-context';
import { SidebarMenuAction, SidebarMenuButton, SidebarMenuItem } from '@/sidebar/sidebar-ui';
import { SourceIcon } from '@/sidebar/source-icon';
import { sourceLabels, rowDescription } from '@/sidebar/source-labels';
import { LineSample } from '@/widgets/line-sample';

const styles = stylex.create({
	railDot: { position: 'absolute', insetBlockStart: -4, insetInlineEnd: -4 },
	// The sidebar's rows are already secondary
	hidden: {
		color: colorVars['--color-text-disabled'],
	},
	labels: {
		display: 'grid',
		flex: 1,
		minWidth: 0,
		lineHeight: 1.25,
		textAlign: 'start',
	},
	name: {
		overflow: 'hidden',
		fontWeight: 500,
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
	},
	detail: {
		overflow: 'hidden',
		color: colorVars['--color-text-secondary'],
		fontSize: typeScaleVars['--text-supporting-size'],
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
	},
	reconnecting: {
		color: colorVars['--color-text-error'],
	},
	noRobotCode: {
		color: colorVars['--color-text-warning'],
	},
	sample: {
		display: 'flex',
		flexShrink: 0,
		color: colorVars['--color-icon-secondary'],
	},
	// Fits the icon it takes the place of, like the entry browser's
	check: {
		width: 16,
		height: 16,
	},
	// Covers the rows it passes over, like a dragged dashboard
	dragged: {
		borderRadius: radiusVars['--radius-element'],
		backgroundColor: colorVars['--color-background-body'],
	},
	icon: {
		position: 'relative',
	},
	tooltip: {
		maxWidth: 320,
		overflowWrap: 'anywhere',
		whiteSpace: 'pre-line',
	},
});

/** Flash a row when it's pointed out, ex. when the user opens a log that's already open */
function useHighlight(id: string) {
	const ref = useRef<HTMLLIElement>(null);
	const highlight = useSelector(highlightedSourceStore);
	const count = highlight?.id === id ? highlight.count : undefined;
	useEffect(() => {
		if (count === undefined || ref.current === null) {
			return;
		}
		ref.current.scrollIntoView({ block: 'nearest' });
		if (!reducesMotion()) {
			ref.current.animate([{ backgroundColor: 'var(--color-background-muted)' }, { backgroundColor: 'transparent' }], {
				duration: duration.medium * 1000 * 4,
				easing: 'ease-out',
			});
		}
	}, [count]);
	return ref;
}

function useDisplaySource(source: Source, visibleIndex: number | undefined): Source {
	const interactive = useSyncExternalStore(subscribeData, () => visibleIndex === 0 && getTimeRange() !== undefined);
	return source.type === 'log' && source.status === 'loading' && interactive ? { ...source, status: 'loaded' } : source;
}

export function SourceRow({
	source,
	visibleIndex,
	sampled,
	logIndex,
	menuItems,
	header,
	onOpenChange,
	railDot = false,
	renderSwitcher,
}: {
	source: Source;
	/** Position among the visible sources, `undefined` while hidden */
	visibleIndex: number | undefined;
	/** Whether to show the row's line style, only while several sources are visible since widgets draw one solid */
	sampled: boolean;
	/** Position among the logs, `undefined` for the live session */
	logIndex: number | undefined;
	menuItems: MenuEntry[];
	header?: ReactNode;
	onOpenChange?: (open: boolean) => void;
	/** Marks the row's icon in the rail, ex. the live session's while the simulator's robot is enabled */
	railDot?: boolean;
	renderSwitcher?: ((sample: ReactNode) => ReactNode) | undefined;
}) {
	const { collapsed } = useSidebar();
	const id = sourceId(source);
	const ref = useHighlight(id);
	const { setElement, handleRef, isDragSource, draggable } = useSourceSortable(source, logIndex);
	const [contextMenuOpen, setContextMenuOpen] = useState(false);
	// Only the first visible log can be used while loading. Moving it to another window still needs all samples.
	const display = useDisplaySource(source, visibleIndex);
	const { name, detail } = sourceLabels(display);
	const hidden = visibleIndex === undefined;
	const description = rowDescription(display, collapsed, hidden);
	const sample = !hidden && sampled && (
		<span data-replaced-by-action="" {...stylex.props(styles.sample)}>
			<LineSample index={visibleIndex} />
		</span>
	);

	return (
		<SidebarMenuItem
			ref={(element) => {
				ref.current = element;
				setElement(element);
			}}
			// Where a source dragged from another window goes, see `dropIndex()`
			data-log-index={logIndex}
			data-session-picker={renderSwitcher ? '' : undefined}
			onPointerLeave={(event) => {
				event.currentTarget.toggleAttribute('data-watch-hover', false);
			}}
			xstyle={isDragSource && styles.dragged}
		>
			<AppContextMenu items={menuItems} label={`${name} actions`} onOpenChange={setContextMenuOpen}>
				<Tooltip
					content={<span {...stylex.props(styles.tooltip)}>{description}</span>}
					placement="end"
					isEnabled={description !== '' && !isDragSource && !contextMenuOpen}
				>
					<SidebarMenuButton
						ref={handleRef}
						hasHoverFill={!renderSwitcher}
						size="lg"
						// A checkbox like the one it shows while hovered. dnd-kit would overwrite `aria-pressed` on a button.
						role="checkbox"
						aria-checked={!hidden}
						aria-label={renderSwitcher ? name : undefined}
						xstyle={hidden && styles.hidden}
						onClick={(event) => {
							// Dropping a drag prevents its click. Some browsers send a click when the finger lifts after opening
							// the context menu.
							if (event.defaultPrevented || contextMenuOpen) {
								return;
							}
							if (event.altKey) {
								solo(source);
							} else {
								toggleHidden(source);
							}
						}}
						onKeyDown={(event) => {
							// Space is only for dragging, even while the previous drop is settling.
							if (draggable && event.key === ' ') {
								event.preventDefault();
							}
						}}
					>
						{/* The checkbox takes the icon's place while the row is hovered, see `sidebar-ui.css` */}
						<span data-source-icon="" {...stylex.props(styles.icon)}>
							<SourceIcon source={display} />
							{collapsed && railDot && <StatusDot variant="success" label="Robot enabled" xstyle={styles.railDot} />}
							{!collapsed && (
								<CheckboxIndicator
									data-source-check=""
									state={hidden ? 'unchecked' : 'checked'}
									size="sm"
									xstyle={styles.check}
								/>
							)}
						</span>
						{!renderSwitcher && (
							<SourceLabels
								name={name}
								detail={detail}
								live={source.type === 'live'}
								status={display.status}
								hidden={hidden}
							/>
						)}
						{!renderSwitcher && sample}
					</SidebarMenuButton>
				</Tooltip>
			</AppContextMenu>
			{renderSwitcher?.(sample)}
			<SidebarMenuAction>
				<AppActionMenu
					items={() => menuItems}
					label="Actions"
					accessibleLabel={`${name} actions`}
					header={header}
					menuWidth={240}
					onOpenChange={onOpenChange}
				/>
			</SidebarMenuAction>
		</SidebarMenuItem>
	);
}

/** A source's name and detail. Only live connection states morph. */
export function SourceLabels({
	name,
	detail,
	live = false,
	status,
	hidden = false,
}: {
	name: string;
	detail?: string | undefined;
	live?: boolean;
	status?: Source['status'] | undefined;
	hidden?: boolean;
}) {
	return (
		<span data-source-labels="" {...stylex.props(styles.labels)}>
			<span {...stylex.props(styles.name, hidden && styles.hidden)}>{name}</span>
			{detail !== undefined &&
				(live ? (
					<FittedText
						text={detail}
						xstyle={[
							styles.detail,
							hidden && styles.hidden,
							status === 'reconnecting' && styles.reconnecting,
							status === 'no-robot-code' && styles.noRobotCode,
						]}
					/>
				) : (
					<span {...stylex.props(styles.detail, hidden && styles.hidden)}>{detail}</span>
				))}
		</span>
	);
}

/**
 * Use plain text when the label overflows so CSS can draw an ellipsis across the whole label.
 */
function FittedText({ text, xstyle }: { text: string; xstyle: stylex.StyleXStyles }) {
	const ref = useRef<HTMLSpanElement>(null!);
	const [overflowing, setOverflowing] = useState(false);
	const measure = () => {
		// Can run after it's unmounted
		const element: HTMLSpanElement | null = ref.current;
		if (element !== null) {
			setOverflowing(element.scrollWidth > element.clientWidth);
		}
	};
	useResizeObserver({ ref, onResize: measure });
	// Text that changed may fit now, or not anymore
	useLayoutEffect(measure, [text]);
	return (
		<span ref={ref} {...stylex.props(xstyle)}>
			{overflowing ? text : <TextMorph as="span">{text}</TextMorph>}
		</span>
	);
}

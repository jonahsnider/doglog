import { RemoveEntry } from './remove-entry';
import { colorVars, spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { type ReactNode, type RefObject, use, useRef, useState } from 'react';
import { useHotkey } from '@tanstack/react-hotkeys';
import { useDragOperation } from '@dnd-kit/react';
import { PaneMenuOpenContext } from '@/panes/pane-interaction';
import { useResizeObserver, useTimeout } from 'usehooks-ts';
import { LegendToggle } from '@/widgets/legend/legend-toggle';
import { axisWidth } from '@/widgets/graph/plot';
import { graphSection } from '@doglog/dashboards/widgets/graph/roles';
import { LegendScrollArea } from '@/widgets/legend/legend-scroll-area';
import { Legend, type LegendItem } from '@/widgets/legend/legend';
import { useLegendHighlight } from '@/widgets/legend/use-legend-highlight';
import { bindingColor } from '@/widgets/series-color';
import type { WidgetBinding } from '@/widgets/widget-type';

const styles = stylex.create({
	container: { display: 'contents' },
	toggle: {
		alignSelf: 'flex-start',
		display: 'flex',
		alignItems: 'center',
		paddingInline: spacingVars['--spacing-2'],
		height: '1.75rem',
		flexShrink: 0,
	},
	collapsed: { height: 0, visibility: 'hidden' },
	expanded: {
		position: 'absolute',
		insetInline: 0,
		top: '1.75rem',
		maxHeight: '40%',
		zIndex: 1,
		backgroundColor: colorVars['--color-background-surface'],
	},
	legends: {
		display: 'flex',
		alignItems: 'flex-start',
		columnGap: spacingVars['--spacing-6'],
		paddingInline: spacingVars['--spacing-2'],
		paddingTop: spacingVars['--spacing-2'],
		paddingBottom: spacingVars['--spacing-3'],
	},
	side: {
		minWidth: 0,
		flex: 1,
		maxWidth: 'max-content',
	},
	right: {
		marginInlineStart: 'auto',
		justifyContent: 'flex-end',
	},
	unit: {
		pointerEvents: 'none',
		position: 'absolute',
		top: spacingVars['--spacing-0-5'],
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
		paddingInline: spacingVars['--spacing-2'],
		fontSize: typeScaleVars['--text-supporting-size'],
		lineHeight: '1rem',
		color: colorVars['--color-text-secondary'],
	},
});

const rightSide = [styles.side, styles.right];

// Each axis wraps independently, but shortened names must distinguish entries across both axes.
export function GraphLegend({
	graphRef,
	plotted,
	onHighlight,
}: {
	graphRef: RefObject<HTMLDivElement>;
	plotted: readonly WidgetBinding[];
	onHighlight: (bindingId: string | undefined) => void;
}) {
	const names = plotted.map((binding) => binding.name);
	const items = plotted.map((binding, index): LegendItem & { right: boolean } => ({
		binding,
		controls: <RemoveEntry binding={binding} />,
		color: bindingColor(binding, index),
		dimmed: binding.entry === undefined,
		right: graphSection(binding.role) === 'right',
	}));
	const left = items.filter((item) => !item.right);
	const right = items.filter((item) => item.right);
	return items.length === 0 ? undefined : (
		<LegendContainer graphRef={graphRef} count={items.length} onHighlight={onHighlight}>
			{left.length > 0 && (
				<Legend items={left} dropRole="left" roles={false} distinctFrom={names} xstyle={styles.side} />
			)}
			{right.length > 0 && (
				<Legend items={right} dropRole="right" roles={false} distinctFrom={names} xstyle={rightSide} />
			)}
		</LegendContainer>
	);
}

function LegendContainer({
	graphRef,
	count,
	onHighlight,
	children,
}: {
	graphRef: RefObject<HTMLDivElement>;
	count: number;
	onHighlight: (bindingId: string | undefined) => void;
	children: ReactNode;
}) {
	const content = useRef<HTMLDivElement>(null!);
	const toggle = useRef<HTMLButtonElement>(null);
	const [compact, setCompact] = useState(false);
	const [mode, setMode] = useState<'closed' | 'waiting' | 'preview' | 'pinned'>('closed');
	const [hovered, setHovered] = useState(false);
	const [focus, setFocus] = useState<'keyboard' | 'picker'>();
	const menuOpen = use(PaneMenuOpenContext);
	const { source } = useDragOperation();
	const busy = menuOpen || Boolean(source) || focus === 'picker';
	const open = mode === 'preview' || mode === 'pinned';
	const highlight = useLegendHighlight(onHighlight);
	const close = () => {
		if (focus === 'keyboard') {
			toggle.current?.focus();
		}
		highlight.onPointerLeave();
		setMode('closed');
	};
	useTimeout(() => setMode('preview'), mode === 'waiting' ? 200 : null);
	useTimeout(close, mode === 'preview' && !hovered && !busy && focus === undefined ? 150 : null);
	useHotkey('Escape', close, { enabled: open && !busy, conflictBehavior: 'allow' });
	// Keep the wrapped rows laid out while collapsed so resizing or removing entries can restore the legend.
	const measure = () => {
		if (content.current === null || graphRef.current === null) {
			return;
		}
		const crowded = content.current.offsetHeight > graphRef.current.clientHeight * 0.3;
		setCompact(crowded);
		if (!crowded) {
			setMode('closed');
		}
	};
	useResizeObserver({ ref: graphRef, onResize: measure });
	useResizeObserver({ ref: content, onResize: measure });
	return (
		<div
			{...stylex.props(styles.container)}
			onPointerEnter={(event) => {
				if (compact && event.pointerType === 'mouse') {
					setHovered(true);
					if (mode === 'closed' && !busy && event.buttons === 0) {
						setMode('waiting');
					}
				}
			}}
			onPointerLeave={(event) => {
				if (event.pointerType === 'mouse') {
					setHovered(false);
					if (mode === 'waiting') {
						setMode('closed');
					}
				}
			}}
			onFocusCapture={(event) => {
				// The color picker renders in a portal, outside the legend's DOM.
				if (!event.currentTarget.contains(event.target)) {
					setFocus('picker');
				} else if (toggle.current?.contains(event.target) !== true && event.target.matches(':focus-visible')) {
					setFocus('keyboard');
				}
			}}
			onBlurCapture={() => setFocus(undefined)}
		>
			{compact && (
				<div {...stylex.props(styles.toggle)}>
					<LegendToggle
						ref={toggle}
						label={count === 1 ? '1 entry' : `${count} entries`}
						open={open}
						onToggle={() => {
							if (mode === 'pinned') {
								close();
							} else {
								setMode('pinned');
							}
						}}
					/>
				</div>
			)}
			<LegendScrollArea xstyle={compact ? (open ? styles.expanded : styles.collapsed) : undefined} {...highlight}>
				<div ref={content} {...stylex.props(styles.legends)}>
					{children}
				</div>
			</LegendScrollArea>
		</div>
	);
}

/** The unit of a y-axis, above its labels */
export function AxisUnit({
	label,
	side,
	offset = 0,
}: {
	offset?: number;
	label: string | undefined;
	side: 'left' | 'right';
}) {
	return label === undefined ? undefined : (
		<span
			{...stylex.props(styles.unit)}
			style={{ width: axisWidth, [side]: offset, textAlign: side === 'left' ? 'right' : 'left' }}
		>
			{label}
		</span>
	);
}

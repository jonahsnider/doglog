import { colorVars, durationVars, easeVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { type HTMLAttributes, type ReactNode, type RefObject, use, useRef, useState } from 'react';
import { useLegendCollapsed } from './collapsed';
import { useHotkey } from '@tanstack/react-hotkeys';
import { useDragOperation } from '@dnd-kit/react';
import { PaneMenuOpenContext } from '@/panes/pane-interaction';
import { useResizeObserver, useTimeout } from 'usehooks-ts';
import { LegendToggle } from '@/widgets/legend/legend-toggle';
import { FadingScrollArea } from '@/components/fading-scroll-area';
import type { useLegendHighlight } from './use-legend-highlight';

const styles = stylex.create({
	container: { display: 'contents' },
	motion: {
		transitionDuration: `calc(${durationVars['--duration-fast-max']} * var(--motion-scale))`,
		transitionTimingFunction: easeVars['--ease-move'],
	},
	region: {
		display: 'grid',
		gridTemplateRows: '1fr',
		minHeight: 0,
		transitionProperty: 'grid-template-rows, grid-template-columns, opacity',
	},
	toggle: {
		transitionProperty: 'margin-bottom',
		zIndex: 1,
		alignSelf: 'flex-start',
		display: 'flex',
		alignItems: 'center',
		height: '1.75rem',
		flexShrink: 0,
	},
	inlineToggle: { marginBottom: '-1.75rem' },
	collapsed: { gridTemplateRows: '0fr', opacity: 0 },
	expanded: {
		position: 'absolute',
		insetInline: 0,
		top: '1.75rem',
		maxHeight: '40%',
		zIndex: 1,
		backgroundColor: colorVars['--color-background-surface'],
	},
	inline: { flexShrink: 0 },
	overlay: { gridTemplateColumns: 'minmax(0, 1fr)' },
	hiddenOverlay: { gridTemplateColumns: 'minmax(0, 0fr)' },
	rows: { paddingInlineStart: spacingVars['--spacing-5'] },
	// Center the first 24px row beside the fixed 28px toggle.
	aligned: { paddingTop: spacingVars['--spacing-0-5'] },
});

type CollapsibleLegendProps = {
	widgetRef: RefObject<HTMLDivElement>;
	count: number;
	overlay?: boolean;
	previewStyle?: stylex.StyleXStyles;
	axis?: 'block' | 'both';
	highlight?: ReturnType<typeof useLegendHighlight>;
	toggleStyle?: stylex.StyleXStyles;
	contentStyle: stylex.StyleXStyles;
	children: ReactNode;
};

export function CollapsibleLegend(props: CollapsibleLegendProps) {
	return props.count === 0 ? null : <LegendContainer {...props} />;
}

function useCrowdedLegend(widgetRef: RefObject<HTMLDivElement>) {
	const content = useRef<HTMLDivElement>(null!);
	const [crowded, setCrowded] = useState(false);
	// Keep the wrapped rows laid out while collapsed so resizing or removing entries can restore the legend.
	const measure = () => {
		if (content.current === null || widgetRef.current === null) {
			return;
		}
		setCrowded(content.current.offsetHeight > widgetRef.current.clientHeight * 0.3);
	};
	useResizeObserver({ ref: widgetRef, onResize: measure });
	useResizeObserver({ ref: content, onResize: measure });
	return { content, crowded };
}

function LegendContainer({
	widgetRef,
	count,
	overlay = false,
	previewStyle,
	axis,
	highlight,
	toggleStyle,
	contentStyle,
	children,
}: CollapsibleLegendProps) {
	const { content, crowded } = useCrowdedLegend(widgetRef);
	const canCollapse = count >= 3;
	const { compact, open, toggle, onToggle, events } = useLegendToggle(crowded, canCollapse, highlight);
	// Keep a closing preview floating until the rows return inline.
	const hidden = compact && !open;
	const [floating, setFloating] = useState(false);
	if (!hidden && floating !== compact) {
		setFloating(compact);
	}
	return (
		<div {...stylex.props(styles.container)} {...events}>
			{(canCollapse || compact) && (
				<div {...stylex.props(styles.toggle, styles.motion, compact ? toggleStyle : styles.inlineToggle)}>
					<LegendToggle
						ref={toggle}
						label={count === 1 ? '1 entry' : `${count} entries`}
						showCount={compact}
						open={!hidden}
						onToggle={onToggle}
					/>
				</div>
			)}
			<div
				inert={hidden}
				{...stylex.props(
					overlay ? styles.overlay : styles.inline,
					floating && [!overlay && styles.expanded, previewStyle],
					styles.region,
					styles.motion,
					hidden && [styles.collapsed, overlay && styles.hiddenOverlay],
				)}
			>
				<FadingScrollArea label="Widget legend" axis={axis} {...highlight}>
					<div ref={content} {...stylex.props(canCollapse && styles.rows)}>
						<div {...stylex.props(contentStyle, canCollapse && styles.aligned)}>{children}</div>
					</div>
				</FadingScrollArea>
			</div>
		</div>
	);
}

function useLegendToggle(crowded: boolean, canCollapse: boolean, highlight: CollapsibleLegendProps['highlight']) {
	const [collapsed, setCollapsed] = useLegendCollapsed(canCollapse);
	const [mode, setMode] = useState<LegendMode>('closed');
	const open = mode === 'preview' || mode === 'pinned';
	// A pinned legend can sit inline when there's room. Only previews float over a roomy widget.
	const compact = crowded || collapsed;
	if (mode === 'pinned' ? collapsed : !compact && mode !== 'closed') {
		setMode('closed');
	}
	const { toggle, events, canEscape, canDismiss, returnFocus } = useLegendInteractions(compact, mode, setMode);
	const close = () => {
		if (!compact || mode === 'pinned') {
			setCollapsed(true);
		}
		returnFocus();
		highlight?.onPointerLeave();
		setMode('closed');
	};
	const onToggle = () => {
		if (!compact || mode === 'pinned') {
			close();
		} else {
			setCollapsed(false);
			setMode('pinned');
		}
	};
	useTimeout(() => setMode('preview'), mode === 'waiting' ? 200 : null);
	useTimeout(close, mode === 'preview' && canDismiss ? 150 : null);
	useHotkey('Escape', close, { enabled: open && canEscape, conflictBehavior: 'allow' });
	return { compact, open, toggle, onToggle, events };
}

type LegendMode = 'closed' | 'waiting' | 'preview' | 'pinned';
function useLegendInteractions(compact: boolean, mode: LegendMode, setMode: (mode: LegendMode) => void) {
	const [hovered, setHovered] = useState(false);
	const menuOpen = use(PaneMenuOpenContext);
	const { source } = useDragOperation();
	const [focus, setFocus] = useState<'keyboard' | 'picker' | 'toggle'>();
	const busy = menuOpen || Boolean(source) || focus === 'picker';
	const canDismiss = !hovered && !busy && focus !== 'keyboard';
	const canEscape = !busy && (compact || hovered || focus !== undefined);
	const button = useRef<HTMLButtonElement | null>(null);
	const returnFocus = () => {
		if (focus === 'keyboard') {
			button.current?.focus();
		}
	};
	const events: HTMLAttributes<HTMLDivElement> = {
		onPointerEnter(event) {
			if (compact && event.pointerType === 'mouse') {
				setHovered(true);
				if (mode === 'closed' && !busy && event.buttons === 0) {
					setMode('waiting');
				}
			}
		},
		onPointerLeave(event) {
			if (event.pointerType === 'mouse') {
				setHovered(false);
				if (mode === 'waiting') {
					setMode('closed');
				}
			}
		},

		onFocusCapture(event) {
			// A role menu or color picker renders in a portal, outside the legend's DOM.
			if (!event.currentTarget.contains(event.target)) {
				setFocus('picker');
			} else if (event.target.matches(':focus-visible')) {
				setFocus(button.current?.contains(event.target) === true ? 'toggle' : 'keyboard');
			}
		},
		onBlurCapture: () => setFocus(undefined),
	};
	return { toggle: button, events, canEscape, canDismiss, returnFocus };
}

import { colorVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { type HTMLAttributes, type ReactNode, type RefObject, use, useRef, useState } from 'react';
import { useLegendCollapsed } from './collapsed';
import { useHotkey } from '@tanstack/react-hotkeys';
import { useDragOperation } from '@dnd-kit/react';
import { PaneMenuOpenContext } from '@/panes/pane-interaction';
import { useResizeObserver, useTimeout } from 'usehooks-ts';
import { LegendToggle } from '@/widgets/legend/legend-toggle';
import { FadingScrollArea } from '@/components/fading-scroll-area';
import { IconButton } from '@astryxdesign/core/IconButton';
import ChevronDownIcon from 'lucide-react/icons/chevron-down';
import type { useLegendHighlight } from './use-legend-highlight';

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
	inline: { flexShrink: 0 },
	hiddenOverlay: { width: 0 },
	rows: { position: 'relative', paddingInlineStart: spacingVars['--spacing-5'] },
	collapse: {
		position: 'absolute',
		insetInlineStart: 0,
		width: 20,
		minWidth: 20,
		height: 24,
		padding: 0,
	},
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
	const viewportStyle = open
		? [!overlay && styles.expanded, previewStyle]
		: [styles.collapsed, overlay && styles.hiddenOverlay];
	return (
		<div {...stylex.props(styles.container)} {...events}>
			{compact && (
				<div {...stylex.props(styles.toggle, toggleStyle)}>
					<LegendToggle
						ref={toggle}
						label={count === 1 ? '1 entry' : `${count} entries`}
						open={open}
						onToggle={onToggle}
					/>
				</div>
			)}
			<FadingScrollArea
				label="Widget legend"
				axis={axis}
				xstyle={[!overlay && styles.inline, compact && viewportStyle]}
				{...highlight}
			>
				<div ref={content} {...stylex.props(canCollapse && styles.rows)}>
					<div {...stylex.props(contentStyle)}>
						{canCollapse && !compact && (
							<IconButton
								variant="ghost"
								size="sm"
								icon={<ChevronDownIcon size={14} />}
								label="Collapse legend"
								xstyle={styles.collapse}
								ref={toggle}
								onClick={onToggle}
							/>
						)}
						{children}
					</div>
				</div>
			</FadingScrollArea>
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
	const { toggle, events, canEscape, canDismiss, returnFocus, keepFocus } = useLegendInteractions(
		compact,
		mode,
		setMode,
	);
	const close = () => {
		if (!compact || mode === 'pinned') {
			setCollapsed(true);
		}
		returnFocus();
		if (!compact) {
			keepFocus();
		}
		highlight?.onPointerLeave();
		setMode('closed');
	};
	const onToggle = () => {
		if (!compact || mode === 'pinned') {
			close();
		} else {
			if (!crowded) {
				keepFocus();
			}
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
	// The count button replaces the chevron in the tab order when the legend collapses.
	const restoreFocus = useRef(false);
	const toggle = (element: HTMLButtonElement | null) => {
		button.current = element;
		if (element && restoreFocus.current) {
			restoreFocus.current = false;
			element.focus();
		}
	};

	const keepFocus = () => {
		restoreFocus.current = button.current?.matches(':focus-visible') === true;
	};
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
	return { toggle, events, canEscape, canDismiss, returnFocus, keepFocus };
}

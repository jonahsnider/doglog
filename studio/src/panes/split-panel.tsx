import * as stylex from '@stylexjs/stylex';
import { useLayoutEffect, useRef } from 'react';
import { Panel, type PanelProps } from 'react-resizable-panels';
import type { SplitDirection } from '@doglog/dashboards/panes/layout';
import { dividerSize } from '@/panes/pane-size';

/** How a child of a split takes part in its animation, see `SplitView` */
export type SplitPanelAnimation = {
	/** Growing in from nothing, shrinking away, or resizing with its panel to make room or fill in */
	role: 'enter' | 'leave' | 'stay';
	/** Its share of the split before the animation, as a percentage */
	from: number;
	/** Final size in pixels for widgets that frame their content as the divider moves */
	target: number | undefined;
	/** In the closing timing, which is quicker and accelerates */
	closing: boolean;
	/** Its share of the split at the end, or before the animation when leaving */
	size: number;
	/** Dividers in the split when it has that share */
	dividers: number;
	/** The edge an entering or leaving child's content is pinned to, beside the children that stay */
	pin: 'start' | 'end';
};

const styles = stylex.create({
	content: { width: '100%', height: '100%' },
	// Its size doesn't depend on its content, so the browser can skip laying it out while it slides. Not
	// `strict`, whose paint containment would clip the pane's shadow.
	animatingRow: (width: string) => ({ flex: 'none', contain: 'size layout style', width }),
	animatingColumn: (height: string) => ({ flex: 'none', contain: 'size layout style', height }),
});

/**
 * An entering or leaving child's content is cut at the edge it isn't pinned to. Its other edges aren't clipped, so it
 * keeps its shadow and corners while it animates.
 */
function clipPath(pin: SplitPanelAnimation['pin'], row: boolean): string {
	// `inset()` takes the top, right, bottom, and left edges
	const cutEdge = row ? (pin === 'start' ? 1 : 3) : pin === 'start' ? 2 : 0;
	return `inset(${[0, 1, 2, 3].map((edge) => (edge === cutEdge ? '0' : '-100vmax')).join(' ')})`;
}

/**
 * One child of a split. While the split animates, the children that stay resize with their panels, so they keep touching
 * the child entering or leaving, which keeps one size and slides in or out beside them.
 */
export function SplitPanel({
	direction,
	animation,
	hidden,
	children,
	...props
}: Omit<PanelProps, 'style' | 'elementRef'> & {
	direction: SplitDirection;
	animation: SplitPanelAnimation | undefined;
	/** Hidden by a zoomed pane in another child of the split */
	hidden: boolean;
}) {
	const row = direction === 'row';
	const sliding = animation !== undefined && animation.role !== 'stay';
	// Measured against the split with container units
	const size = `calc((${row ? '100cqw' : '100cqh'} - ${(animation?.dividers ?? 0) * dividerSize}px) * ${animation?.size ?? 1})`;
	// Read by the keyframes in `index.css`, set on the panel itself since its `style` goes to an element inside it
	const element = useRef<HTMLDivElement>(null);
	const from = String(animation?.from ?? 0);
	// A leaving child ends at nothing, the others at the share they keep
	const to = String(animation?.role === 'leave' ? 0 : (animation?.size ?? 0) * 100);
	useLayoutEffect(() => {
		element.current?.style.setProperty('--split-from', from);
		element.current?.style.setProperty('--split-to', to);
	}, [from, to]);

	return (
		<Panel
			{...props}
			className="split-panel-content"
			data-split-animation={animation?.role}
			data-split-direction={direction}
			data-split-target={animation?.target}
			data-split-closing={animation?.closing === true || undefined}
			data-split-hidden={hidden || undefined}
			elementRef={element}
			// Visible, so panes' shadows reach into the gaps between them
			style={{
				overflow: 'visible',
				...(sliding && {
					clipPath: clipPath(animation.pin, row),
					display: 'flex',
					flexDirection: row ? 'row' : 'column',
					justifyContent: animation.pin === 'start' ? 'flex-start' : 'flex-end',
				}),
			}}
		>
			<div
				{...stylex.props(styles.content, sliding && (row ? styles.animatingRow(size) : styles.animatingColumn(size)))}
			>
				{children}
			</div>
		</Panel>
	);
}

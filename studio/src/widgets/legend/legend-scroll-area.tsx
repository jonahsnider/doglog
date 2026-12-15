import { mergeRefs } from '@astryxdesign/core/utils';
import { useScrollableArea } from '@astryxdesign/core/hooks';
import { scrollFade } from '@/components/scroll-fade';
import * as stylex from '@stylexjs/stylex';
import type { ComponentPropsWithRef } from 'react';

const styles = stylex.create({
	abovePlot: {
		maxHeight: '30%',
		flexShrink: 0,
	},
	viewport: {
		outlineOffset: { default: null, ':focus-visible': -2 },
	},
});

export function LegendScrollArea({
	children,
	xstyle = styles.abovePlot,
	axis = 'block',
	contentStyle,
	...props
}: Pick<ComponentPropsWithRef<'div'>, 'children' | 'ref' | 'onPointerOver' | 'onPointerLeave'> & {
	axis?: 'block' | 'both';
	xstyle?: stylex.StyleXStyles;
	contentStyle?: stylex.StyleXStyles;
}) {
	const scroll = useScrollableArea({
		axis,
		keyboardAccess: { owner: 'viewport', label: 'Widget legend' },
	});
	return (
		<div
			data-scroll-fade=""
			{...scroll.getViewportProps<HTMLDivElement>({
				...props,
				ref: props.ref ? mergeRefs(props.ref, scrollFade) : scrollFade,
				xstyle: [styles.viewport, xstyle],
				onKeyDown: (event) => {
					// Let the browser scroll the focused viewport instead of seeking the timeline.
					if (event.target === event.currentTarget && (event.key === 'Home' || event.key === 'End')) {
						event.stopPropagation();
					}
				},
			})}
		>
			<div {...scroll.getContentProps<HTMLDivElement>({ xstyle: contentStyle })}>{children}</div>
		</div>
	);
}

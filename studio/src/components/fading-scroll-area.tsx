import { mergeRefs } from '@astryxdesign/core/utils';
import { useScrollableArea } from '@astryxdesign/core/hooks';
import { scrollFade } from '@/components/scroll-fade';
import * as stylex from '@stylexjs/stylex';
import type { ComponentPropsWithRef } from 'react';

const styles = stylex.create({
	viewport: {
		minHeight: 0,
		outlineOffset: { default: null, ':focus-visible': -2 },
	},
});

/** Pass a label for a keyboard-scrollable viewport. Trees handle keyboard navigation themselves. */
export function FadingScrollArea({
	children,
	xstyle,
	label,
	pinnedHeight,
	axis = 'block',
	overscroll,
	contentStyle,
	...props
}: Omit<ComponentPropsWithRef<'div'>, 'onKeyDown'> & {
	label?: string;
	pinnedHeight?: number;
	axis?: 'block' | 'both';
	overscroll?: 'allow' | 'contain';
	xstyle?: stylex.StyleXStyles;
	contentStyle?: stylex.StyleXStyles;
}) {
	const scroll = useScrollableArea({
		axis,
		overscroll,
		keyboardAccess: label === undefined ? { owner: 'content' } : { owner: 'viewport', label },
	});
	const style = { ...props.style, '--scroll-fade-inset': pinnedHeight === undefined ? undefined : `${pinnedHeight}px` };
	return (
		<div
			data-scroll-fade=""
			{...scroll.getViewportProps<HTMLDivElement>({
				...props,
				style,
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

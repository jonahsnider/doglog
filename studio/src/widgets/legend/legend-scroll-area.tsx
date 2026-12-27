import { FadingScrollArea } from '@/components/fading-scroll-area';
import * as stylex from '@stylexjs/stylex';
import type { ComponentProps } from 'react';

const styles = stylex.create({
	abovePlot: { maxHeight: '30%', flexShrink: 0 },
});

export function LegendScrollArea({
	xstyle = styles.abovePlot,
	...props
}: Omit<ComponentProps<typeof FadingScrollArea>, 'label'>) {
	return <FadingScrollArea label="Widget legend" xstyle={xstyle} {...props} />;
}

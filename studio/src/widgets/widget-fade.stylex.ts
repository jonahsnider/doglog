import { durationVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';

const fadeIn = stylex.keyframes({ from: { opacity: 0 } });

export const widgetFade = stylex.create({
	// Like the app fading in over the app shell
	fadeIn: {
		animationName: fadeIn,
		animationDuration: `calc(${durationVars['--duration-fast-min']} * var(--motion-scale))`,
		animationTimingFunction: 'ease-out',
	},
});

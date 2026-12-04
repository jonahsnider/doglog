import * as stylex from '@stylexjs/stylex';

export const frameConsts = stylex.defineConsts({
	// The shadow of the cards on the frame, pages and panes. Astryx's `--shadow-low`, but half as dark in light mode,
	// where it stands out much more against the frame.
	cardShadow:
		'0px 1px 1px light-dark(rgba(0, 0, 0, 0.05), rgba(0, 0, 0, 0.2)), 0px 2px 8px light-dark(rgba(0, 0, 0, 0.05), rgba(0, 0, 0, 0.2))',
});

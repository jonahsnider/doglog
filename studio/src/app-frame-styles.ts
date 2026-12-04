import { borderVars, colorVars, durationVars, easeVars, radiusVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { frameConsts } from './app-frame.stylex';

/** The app frame's layout, shared by the root route and the shell prerendered into `index.html`, see `app-shell.tsx` */
export const frameStyles = stylex.create({
	frame: {
		'--sidebar-width': '17.25rem',
		'--sidebar-width-icon': '2.625rem',
		display: 'flex',
		flexDirection: 'column',
		height: '100svh',
		// The frame's background fills the top safe area. The body and timeline handle the sides themselves.
		paddingTop: 'env(safe-area-inset-top)',
		backgroundColor: colorVars['--color-background-body'],
	},
	// Keep the dashboard above the home indicator even when there is no timeline.
	bottomSafeArea: { height: 'env(safe-area-inset-bottom)', flexShrink: 0 },
	mobileFrame: {
		height: '100dvh',
	},
	// Gives iOS an opaque top edge to extend into the status bar instead of blurring over the app
	webFrame: {
		position: {
			default: null,
			'@media (display-mode: standalone)': { '@supports (-webkit-touch-callout: none)': 'sticky' },
		},
		top: { default: null, '@media (display-mode: standalone)': { '@supports (-webkit-touch-callout: none)': 0 } },
	},
	body: {
		display: 'flex',
		flex: 1,
		minHeight: 0,
		paddingRight: 'env(safe-area-inset-right)',
		paddingLeft: 'env(safe-area-inset-left)',
	},
	// The top bar, pages, and panes keep their own content out of the sides' safe areas instead, so their backgrounds reach
	// the screen's edges in landscape
	mobileBody: {
		flexDirection: 'column',
		paddingRight: 0,
		paddingLeft: 0,
	},
	contents: {
		display: 'contents',
	},
	main: {
		position: 'relative',
		display: 'flex',
		flex: 1,
		flexDirection: 'column',
		width: '100%',
		minWidth: 0,
		// Overlays opened with nothing focused, ex. the command palette from its shortcut, return focus here when they
		// close, and a ring around the whole page doesn't show where anything is
		outline: 'none',
	},
	// Pages have a gap around them, dashboards have it inside. Bordered and raised like panes, which are `Card`s
	page: {
		margin: '0.375rem',
		overflow: 'hidden',
		borderWidth: borderVars['--border-width'],
		borderStyle: 'solid',
		borderColor: colorVars['--color-border'],
		borderRadius: radiusVars['--radius-element'],
		backgroundColor: colorVars['--color-background-surface'],
		boxShadow: frameConsts.cardShadow,
	},
	// Panes fill the screen's width themselves, see `PhonePanes`
	mobilePanes: {
		minHeight: 0,
	},
	// Fills the screen below the top bar like a native app's content, a gap and corners can't follow the screen's rounded
	// corners since CSS doesn't report them
	mobilePage: {
		width: 'auto',
		minHeight: 0,
		margin: 0,
		paddingBottom: 'env(safe-area-inset-bottom, 0px)',
		paddingRight: 'env(safe-area-inset-right)',
		paddingLeft: 'env(safe-area-inset-left)',
		borderWidth: 0,
		borderRadius: 0,
		boxShadow: 'none',
	},
	// Below the title bar's strip, lined up with the rail
	belowStripPanes: {
		marginTop: '2.25rem',
	},
	belowStripPage: {
		marginTop: '2.625rem',
	},
	// Moves below the strip before the sidebar collapses, and back up after it expands
	animated: {
		transitionDuration: `calc(${durationVars['--duration-fast']} * var(--motion-scale))`,
		transitionProperty: 'margin',
		transitionTimingFunction: easeVars['--ease-move'],
	},
});

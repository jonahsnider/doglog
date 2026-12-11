import { colorVars, radiusVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';

const styles = stylex.create({
	dot: {
		position: 'absolute',
		insetBlockStart: -2,
		insetInlineEnd: -2,
		width: 6,
		height: 6,
		borderRadius: radiusVars['--radius-full'],
		backgroundColor: colorVars['--color-text-success'],
	},
});

/** Marks a rail icon, ex. the live session's while the simulator's robot is enabled. Its parent must be positioned. */
export function RailDot() {
	return <span {...stylex.props(styles.dot)} />;
}

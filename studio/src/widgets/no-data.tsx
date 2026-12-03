import { colorVars, spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { type NoDataState, useNoData } from '@/widgets/no-data-state';
import type { WidgetBinding } from '@/widgets/widget-type';

const styles = stylex.create({
	noData: {
		color: colorVars['--color-text-secondary'],
	},
	note: {
		pointerEvents: 'none',
		display: 'flex',
		flexDirection: 'column',
		alignItems: 'center',
		gap: spacingVars['--spacing-0-5'],
		paddingInline: spacingVars['--spacing-2'],
		color: colorVars['--color-text-secondary'],
		textAlign: 'center',
	},
	overlay: {
		position: 'absolute',
		inset: 0,
		justifyContent: 'center',
	},
	reason: {
		fontSize: typeScaleVars['--text-supporting-size'],
		textWrap: 'balance',
	},
});

/** Shown in place of a bound entry's data when no visible source has it */
export function NoData() {
	return <span {...stylex.props(styles.noData)}>No data</span>;
}

/** "No data" and why, centered in a widget's own empty view, or over it, ex. a graph's empty plot */
export function NoDataNote({ state, overlay = false }: { state: NoDataState; overlay?: boolean }) {
	return (
		<div role="status" {...stylex.props(styles.note, overlay && styles.overlay)}>
			<span>No data</span>
			{state.reason !== undefined && <span {...stylex.props(styles.reason)}>{state.reason}</span>}
		</div>
	);
}

/** `NoDataNote` while none of `bindings` has data, see `useNoData()` */
export function WidgetNoData({ bindings, overlay }: { bindings: readonly WidgetBinding[]; overlay?: boolean }) {
	const state = useNoData(bindings);
	return state && <NoDataNote state={state} overlay={overlay} />;
}

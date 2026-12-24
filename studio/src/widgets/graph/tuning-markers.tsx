import { colorVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useTuningHistory, type TuningChange } from '@/tuning/history';
import { useViewRange } from './view';

const styles = stylex.create({
	line: {
		position: 'absolute',
		top: 0,
		bottom: 0,
		borderLeftWidth: 1,
		borderLeftStyle: 'dashed',
		borderLeftColor: colorVars['--color-accent'],
		'::before': {
			content: '""',
			position: 'absolute',
			top: 0,
			left: -3,
			width: 5,
			height: 5,
			backgroundColor: colorVars['--color-accent'],
		},
	},
	change: {
		marginTop: spacingVars['--spacing-1'],
		overflowWrap: 'anywhere',
		maxWidth: 'min(24rem, 70vw)',
		fontVariantNumeric: 'tabular-nums',
	},
});

export function TuningMarkers() {
	const { changes } = useTuningHistory();
	return changes.length > 0 ? <VisibleMarkers changes={changes} /> : null;
}
function VisibleMarkers({ changes }: { changes: readonly TuningChange[] }) {
	const view = useViewRange();
	if (!view || view.end === view.start) {
		return null;
	}
	return changes.map(
		({ time }) =>
			time >= view.start &&
			time <= view.end && (
				<div
					key={time}
					{...stylex.props(styles.line)}
					style={{ left: `${(100 * (time - view.start)) / (view.end - view.start)}%` }}
				/>
			),
	);
}

export function TuningDetails({ time, width }: { time: number; width: number }) {
	const { changes } = useTuningHistory();
	const view = useViewRange();
	if (!view || width <= 0) {
		return null;
	}
	let nearest: TuningChange | undefined;
	let distance = (6 * (view.end - view.start)) / width;
	for (const change of changes) {
		const delta = Math.abs(change.time - time);
		if (delta <= distance && change.time >= view.start && change.time <= view.end) {
			nearest = change;
			distance = delta;
		}
	}
	if (!nearest) {
		return null;
	}
	const { before, after } = nearest;
	return (
		<div {...stylex.props(styles.change)}>
			{Object.entries(after).map(([name, value]) => (
				<div key={name}>
					{name} {JSON.stringify(before[name]) ?? '—'} → {JSON.stringify(value)}
				</div>
			))}
		</div>
	);
}

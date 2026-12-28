import { useMergedRefs } from '@astryxdesign/core/hooks';
import { colorVars, spacingVars, typeScaleVars, typographyVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { displayAt, isDriverDisplay } from './display';
import { useDataVersion } from '@/data/data-store';
import { formatValue } from '@/data/format-value';
import { EntryName } from '@/entries/entry-name';
import { useBindingDrag } from '@/entries/drag';
import { usePaneSidebarSwipe } from '@/panes/use-pane-sidebar-swipe';
import { preferredTargets } from '@/preferred-units';
import { usePreferredUnits } from '@/settings';
import { useCursorTime } from '@/timeline/timeline';
import { NoData } from '@/widgets/no-data';
import { columnFormat } from '@/widgets/table/column-format';
import type { WidgetBinding, WidgetProps } from '@/widgets/widget-type';

const styles = stylex.create({
	list: {
		height: '100%',
		display: 'flex',
		flexDirection: 'column',
		padding: spacingVars['--spacing-3'],
		gap: spacingVars['--spacing-2'],
	},
	item: {
		display: 'flex',
		flexDirection: 'column',
		minHeight: 0,
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		overflow: 'hidden',
	},
	label: {
		maxWidth: '100%',
		alignSelf: 'center',
		fontSize: typeScaleVars['--text-label-size'],
		color: colorVars['--color-text-secondary'],
		whiteSpace: 'nowrap',
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		touchAction: 'none',
	},
	box: {
		width: '100%',
		flex: 1,
		minHeight: 0,
		display: 'flex',
		alignItems: 'center',
		justifyContent: 'center',
		overflow: 'clip',
	},
	text: {
		fontSize: 48,
		lineHeight: 1.2,
		fontWeight: 600,
		fontVariantNumeric: 'tabular-nums',
		whiteSpace: 'pre',
		userSelect: 'text',
		textAlign: 'center',
		width: 'max-content',
		flexShrink: 0,
	},
	display: { fontFamily: typographyVars['--font-family-code'], fontWeight: 400, textAlign: 'start' },
});

// Measure unscaled text so changes to either the content or the pane can resize it without a layout loop.
function fit(text: HTMLDivElement | null) {
	if (!text) {
		return undefined;
	}
	const box = text.parentElement!;
	const observer = new ResizeObserver(() => {
		const scale = Math.min(
			(box.clientWidth * 0.9) / Math.max(1, text.offsetWidth),
			(box.clientHeight * 0.9) / Math.max(1, text.offsetHeight),
			2,
		);
		text.style.transform = `scale(${scale})`;
	});
	observer.observe(box);
	observer.observe(text);
	return () => observer.disconnect();
}

function Reading({ entry, source }: { entry: WidgetBinding['entry']; source: WidgetBinding['source'] }) {
	// Samples change in place, which React Compiler can't see
	'use no memo';
	useDataVersion();
	const time = useCursorTime();
	const preferences = usePreferredUnits();
	const samples = entry?.samples;
	const index = samples && time !== undefined ? samples.indexAtOrBefore(time) : -1;
	const display = entry?.kind === 'string' && isDriverDisplay(entry.name);
	const format = entry && columnFormat(entry, undefined, preferredTargets(preferences), true);
	return (
		<>
			{source?.labeled === true && <div {...stylex.props(styles.label)}>{source.label}</div>}
			<div {...stylex.props(styles.box)}>
				{index < 0 || !samples ? (
					<NoData />
				) : (
					<div ref={fit} {...stylex.props(styles.text, display && styles.display)}>
						{display
							? displayAt(samples, index).map((run, i) => (
									// oxlint-disable-next-line react/no-array-index-key -- Text runs occupy consecutive positions on the display
									<span key={i} style={run.style}>
										{run.text}
									</span>
								))
							: formatValue(samples.value(index), format)}
					</div>
				)}
			</div>
		</>
	);
}

export function ValueWidget({ bindings }: WidgetProps) {
	const swipe = usePaneSidebarSwipe();
	const binding = bindings[0]!;
	const { ref, handleRef, handleProps, handleStyle, registration } = useBindingDrag(binding);

	return (
		<div {...swipe} {...stylex.props(styles.list)} ref={useMergedRefs(ref, swipe.ref)} data-binding-id={binding.id}>
			<div ref={handleRef} {...handleProps} {...stylex.props(styles.label, handleStyle)}>
				<EntryName name={binding.name} />
			</div>
			{registration}
			{[binding, ...binding.others].map(({ entry, source }) => (
				<div key={source?.id ?? binding.id} {...stylex.props(styles.item)}>
					<Reading entry={entry} source={source} />
				</div>
			))}
		</div>
	);
}

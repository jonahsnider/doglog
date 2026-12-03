import * as stylex from '@stylexjs/stylex';
import { useLayoutEffect, useRef, useState } from 'react';
import { useResizeObserver } from 'usehooks-ts';
import { MarqueeText } from '@/components/marquee-text';
import { EntryName } from '@/entries/entry-name';
import { shortenableSegments } from '@/entries/short-names';

const styles = stylex.create({
	grid: { display: 'grid', gridTemplateColumns: 'minmax(0, auto)' },
	// As wide as its text, up to the column, so its width can be measured
	hidden: {
		visibility: 'hidden',
		gridArea: '1 / 1',
		justifySelf: 'start',
		maxWidth: '100%',
		height: 0,
		overflow: 'hidden',
		whiteSpace: 'nowrap',
	},
	shown: { gridArea: '1 / 1' },
});

/**
 * The entry's name, which shortens as few of the segments that don't tell it apart from `distinctFrom` as it needs to
 * fit, from the first, and scrolls on hover when it still doesn't. `onShortestWidth` gets the width of its shortest form.
 */
export function FittedEntryName({
	name,
	distinctFrom,
	onShortestWidth,
}: {
	name: string;
	distinctFrom: readonly string[];
	onShortestWidth?: (width: number) => void;
}) {
	const grid = useRef<HTMLSpanElement>(null!);
	const full = useRef<HTMLSpanElement>(null!);
	const shortenedForms = useRef<(HTMLSpanElement | null)[]>([]);
	const [shortened, setShortened] = useState(0);
	const { length } = shortenableSegments(name, distinctFrom).segments;

	const measure = () => {
		// Can run after it's unmounted, ex. when the field widget switches to 3D
		const room: number | undefined = grid.current?.clientWidth;
		if (room === undefined) {
			return;
		}
		const widths = [full.current, ...shortenedForms.current.slice(0, length)].map((form) => form?.scrollWidth ?? 0);
		const fits = widths.findIndex((width) => width <= room);
		setShortened(fits === -1 ? length : fits);
		onShortestWidth?.(widths.at(-1) ?? 0);
	};
	useResizeObserver({ ref: grid, onResize: measure });
	// The forms also change without resizing, ex. when another entry is added
	useLayoutEffect(measure);

	return (
		<span ref={grid} {...stylex.props(styles.grid)}>
			{/* Never shown, so it stays as wide as the full name, and it's expanded again once there's room */}
			<span ref={full} {...stylex.props(styles.hidden)}>
				<EntryName name={name} />
			</span>
			{/* Each shortened form, never shown, to pick the longest that fits */}
			{Array.from({ length }, (_, index) => (
				<span
					key={index}
					ref={(element) => {
						shortenedForms.current[index] = element;
					}}
					{...stylex.props(styles.hidden)}
				>
					<EntryName name={name} distinctFrom={distinctFrom} shortenedSegments={index + 1} />
				</span>
			))}
			<MarqueeText xstyle={styles.shown}>
				<EntryName name={name} distinctFrom={distinctFrom} shortenedSegments={shortened} />
			</MarqueeText>
		</span>
	);
}

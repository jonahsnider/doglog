import { durationVars, easeVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useSelector } from '@tanstack/react-store';
import type { Atom } from '@tanstack/store';
import { TextMorph } from '@/components/text-morph';

const fadeIn = stylex.keyframes({ from: { opacity: 0 } });

const styles = stylex.create({
	status: {
		animationName: fadeIn,
		animationDuration: `calc(${durationVars['--duration-fast']} * var(--motion-scale))`,
		animationTimingFunction: easeVars['--ease-standard'],
	},
});

/**
 * Fades in each status label as a whole. An undefined title follows download progress without replacing
 * the toast or announcing each percent in its live region.
 */
export function UpdateToastTitle({ title, percent }: { title: string | undefined; percent: Atom<number | undefined> }) {
	const value = useSelector(percent, (progress) => (title === undefined ? progress : undefined));
	const status = title ?? (value === undefined ? 'Downloading update…' : 'Downloading update');
	return (
		<>
			<span key={status} {...stylex.props(styles.status)}>
				{status}
			</span>
			{value !== undefined && (
				<>
					{' '}
					<span aria-live="off">
						<TextMorph as="span">{`${value}%`}</TextMorph>
					</span>
				</>
			)}
		</>
	);
}

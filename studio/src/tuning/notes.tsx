import { colorVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { Fragment } from 'react';
import { TextMorph } from '@/components/text-morph';
const styles = stylex.create({ warning: { color: colorVars['--color-text-warning'] } });
type Note = { text: string; warning?: boolean; morphKey?: string };

/** Notes about a value or the widget, separated by commas, `false` ones are left out */
export function Notes({ notes, xstyle }: { notes: readonly (Note | false)[]; xstyle?: stylex.StyleXStyles }) {
	return (
		<span {...stylex.props(xstyle)}>
			{notes
				.filter((note) => note !== false)
				.map(({ text, warning, morphKey }, index) => {
					const Label = morphKey === undefined ? 'span' : TextMorph;
					return (
						<Fragment key={morphKey ?? text}>
							{index > 0 && ', '}
							<Label {...stylex.props(warning === true && styles.warning)}>{text}</Label>
						</Fragment>
					);
				})}
		</span>
	);
}

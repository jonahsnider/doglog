import { TextInput } from '@astryxdesign/core/TextInput';
import { colorVars, radiusVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useDeferredValue, useMemo, useState } from 'react';
import { formulaInputType } from '@/data/computed-entry';
import type { Entry } from '@/data/data-store';
import { EntryRows } from '@/entries/entry-browser-rows';
import { useSearchExpansion } from '@/entries/search-expansion';
import { buildEntryTree, entryTreeView, toggleSearchGroups } from '@/entries/tree';

const styles = stylex.create({
	entries: {
		display: 'flex',
		flexDirection: 'column',
		flex: 1,
		minHeight: 0,
		borderWidth: 1,
		borderStyle: 'solid',
		borderColor: colorVars['--color-border'],
		borderRadius: radiusVars['--radius-container'],
	},
	search: {
		padding: spacingVars['--spacing-2'],
	},
	rows: {
		flex: 1,
		minHeight: 0,
	},
});

/** The entries a formula can use, clicking one writes it in the formula */
export function FormulaEntries({
	entries,
	onPick,
}: {
	entries: ReadonlyMap<string, Entry>;
	onPick: (name: string) => void;
}) {
	const [query, setQuery] = useState('');
	const deferredQuery = useDeferredValue(query);
	const [expanded, setExpanded] = useState<string[]>([]);
	const [searchToggled, changeSearchExpansion] = useSearchExpansion(deferredQuery);
	// oxlint-disable-next-line studio/no-manual-memo -- Building the tree walks every entry, it shouldn't rerun for each keystroke in the formula
	const nodes = useMemo(
		() => buildEntryTree([...entries.values()].filter((entry) => formulaInputType(entry) !== undefined)),
		[entries],
	);
	const view = toggleSearchGroups(entryTreeView(nodes, expanded, deferredQuery), searchToggled);
	return (
		<div {...stylex.props(styles.entries)}>
			<div {...stylex.props(styles.search)}>
				<TextInput
					type="search"
					label="Search entries"
					isLabelHidden
					startIcon="search"
					placeholder="Search entries"
					size="sm"
					width="100%"
					value={query}
					onChange={setQuery}
				/>
			</div>
			<EntryRows
				view={view}
				label="Entries"
				xstyle={styles.rows}
				dropSection={undefined}
				edited={undefined}
				onExpandedChange={(next) => {
					if (view.highlights) {
						changeSearchExpansion(view.expanded, next);
					} else {
						setExpanded(next);
					}
				}}
				onEntryAction={onPick}
			/>
		</div>
	);
}

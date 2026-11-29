// The Robot editor's field for a part's entry, completing the names of entries in the shown source that can move it. It's a
// text field showing the entry as text, where Astryx's Typeahead shows a picked value as a token.
import { Field } from '@astryxdesign/core/Field';
import { IconButton } from '@astryxdesign/core/IconButton';
import { BaseTypeahead, type SearchableItem, type SearchSource } from '@astryxdesign/core/Typeahead';
import {
	borderVars,
	colorVars,
	durationVars,
	easeVars,
	radiusVars,
	sizeVars,
	spacingVars,
	typeScaleVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import XIcon from 'lucide-react/icons/x';
import { useId, useRef, useState } from 'react';
import { HighlightedText } from '@/components/highlighted-text';
import { type Entry, useEntries } from '@/data/data-store';

/** How many entries are listed at once, searching narrows them */
const shownEntries = 50;
const placeholder = '/Robot/Arm/Position';

// Matches Astryx's small text fields
const styles = stylex.create({
	wrapper: {
		boxSizing: 'border-box',
		position: 'relative',
		display: 'flex',
		alignItems: 'center',
		gap: spacingVars['--spacing-1'],
		height: sizeVars['--size-element-sm'],
		paddingInlineStart: spacingVars['--spacing-2'],
		paddingInlineEnd: spacingVars['--spacing-0-5'],
		borderWidth: borderVars['--border-width'],
		borderStyle: 'solid',
		borderColor: {
			default: colorVars['--color-border-emphasized'],
			':focus-within': colorVars['--color-accent'],
		},
		borderRadius: radiusVars['--radius-element'],
		backgroundColor: colorVars['--color-background-surface'],
		boxShadow: {
			default: 'none',
			':hover:not(:focus-within)': {
				'@media (hover: hover)': `inset 0px 0px 0px 2px color-mix(in srgb, ${colorVars['--color-border-emphasized']} 30%, transparent)`,
			},
			':focus-within': `inset 0px 0px 0px 2px ${colorVars['--color-accent-muted']}`,
		},
		transitionProperty: 'border-color, box-shadow',
		transitionDuration: durationVars['--duration-fast'],
		transitionTimingFunction: easeVars['--ease-standard'],
	},
	// The entry, drawn over the input while it isn't being edited
	value: {
		position: 'absolute',
		insetInlineStart: spacingVars['--spacing-2'],
		insetInlineEnd: `calc(${sizeVars['--size-element-sm']} + ${spacingVars['--spacing-1']})`,
		overflow: 'hidden',
		color: colorVars['--color-text-primary'],
		fontSize: typeScaleVars['--text-body-size'],
		lineHeight: typeScaleVars['--text-body-leading'],
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
		pointerEvents: 'none',
	},
	hidden: { opacity: 0 },
	item: {
		minWidth: 0,
		overflow: 'hidden',
		fontSize: typeScaleVars['--text-label-size'],
		lineHeight: typeScaleVars['--text-label-leading'],
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
	},
});

export function EntryField({
	value,
	accepts,
	onChange,
}: {
	value: string | undefined;
	/** Whether an entry can move the part, which are completed */
	accepts: (entry: Entry) => boolean;
	onChange: (entry: string | undefined) => void;
}) {
	const id = useId();
	const wrapper = useRef<HTMLDivElement>(null);
	const input = useRef<HTMLInputElement>(null);
	const [editing, setEditing] = useState(false);
	const [searched, setSearched] = useState('');
	const poses = useEntries()
		.filter((entry) => accepts(entry))
		.map(({ name }): SearchableItem => ({ id: name, label: name }));
	const source: SearchSource = {
		bootstrap: () => poses.slice(0, shownEntries),
		search: (query) => {
			const typed = query.trim();
			const search = typed.toLowerCase();
			const found = poses.filter(({ id: name }) => name.toLowerCase().includes(search)).slice(0, shownEntries);
			// An entry that isn't in the source can still be named, ex. one the robot code doesn't log yet. It's after the
			// matches, so Enter picks a match.
			return typed === '' || found.some(({ id: name }) => name === typed)
				? found
				: [...found, { id: typed, label: typed }];
		},
	};
	const shown = !editing && value !== undefined;
	return (
		<Field label="Linked log entry" inputID={id} width="100%">
			<div
				ref={wrapper}
				{...stylex.props(styles.wrapper)}
				onFocus={() => setEditing(true)}
				// After a pick, focus stays in the field showing the entry until something is typed
				onInput={() => setEditing(true)}
				onBlur={(event) => {
					if (!event.currentTarget.contains(event.relatedTarget)) {
						setEditing(false);
					}
				}}
			>
				{shown && <span {...stylex.props(styles.value)}>{value}</span>}
				<BaseTypeahead
					ref={input}
					inputId={id}
					anchorRef={wrapper}
					size="sm"
					searchSource={source}
					// The picked entry is shown as the field's text instead of being kept as a value
					value={null}
					onChange={(item) => {
						if (item) {
							onChange(item.id);
							setEditing(false);
						}
					}}
					// While editing, the entry being replaced is shown until something is typed
					placeholder={value ?? placeholder}
					onChangeQuery={setSearched}
					renderItem={(item) => {
						const start = item.label.toLowerCase().indexOf(searched.trim().toLowerCase());
						const length = searched.trim().length;
						return (
							<span {...stylex.props(styles.item)}>
								<HighlightedText
									text={item.label}
									ranges={start === -1 || length === 0 ? undefined : [start, start + length]}
								/>
							</span>
						);
					}}
					debounceMs={0}
					hasEntriesOnFocus
					emptySearchText="Type an entry's name, the shown source has none that can move it"
					inputXStyle={shown ? styles.hidden : undefined}
				/>
				{value !== undefined && (
					<IconButton
						label="Clear linked log entry"
						icon={<XIcon />}
						variant="ghost"
						size="sm"
						onClick={(event) => {
							event.stopPropagation();
							onChange(undefined);
						}}
					/>
				)}
			</div>
		</Field>
	);
}

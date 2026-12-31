// A field for an entry's name, completing the ones it can be. It's a text field showing the entry as text, where Astryx's
// Typeahead shows a picked value as a token. Used by the Robot editor and in extensions, see the extension-ui spec.
import { effects } from '../effects.stylex';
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
import { EntryName } from '@/entries/entry-name';
import { matchRanges, searchEntries } from '@/entries/search';

/** How many entries are listed at once, searching narrows them */
const shownEntries = 50;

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
	disabled: { opacity: effects.dimmedOpacity, pointerEvents: 'none' },
	detail: { color: colorVars['--color-text-secondary'] },
	item: {
		minWidth: 0,
		overflow: 'hidden',
		fontSize: typeScaleVars['--text-label-size'],
		lineHeight: typeScaleVars['--text-label-leading'],
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
	},
});

export type PickableEntry = {
	/** Tells apart entries with the same name from different sources */
	readonly id: string;
	readonly name: string;
	readonly type: string;
	/** Shown after the name, ex. the source when several have the entry */
	readonly detail?: string | undefined;
};

export function EntryPicker({
	label,
	isLabelHidden = false,
	value,
	entries,
	placeholder,
	emptyText,
	allowsUnlisted = false,
	isDisabled = false,
	onChange,
}: {
	label: string;
	isLabelHidden?: boolean;
	/** The picked entry's name */
	value: string | undefined;
	/** The entries that can be picked */
	entries: readonly PickableEntry[];
	placeholder: string;
	/** Shown when no entry matches what's typed */
	emptyText: string;
	/** Whether to offer names no entry has, ex. of one the robot code doesn't log yet */
	allowsUnlisted?: boolean;
	isDisabled?: boolean;
	/** Called with an entry's ID, or the typed name for one that isn't listed */
	onChange: (id: string | undefined) => void;
}) {
	const id = useId();
	const wrapper = useRef<HTMLDivElement>(null);
	const input = useRef<HTMLInputElement>(null);
	const [editing, setEditing] = useState(false);
	const source: SearchSource<PickerItem> = {
		bootstrap: () => entries.slice(0, shownEntries).map((entry) => itemFor(entry)),
		search: (query) => {
			const typed = query.trim();
			const found =
				searchEntries(entries, typed)
					?.slice(0, shownEntries)
					.map(({ obj, 0: name }) => itemFor(obj, name?.indexes)) ??
				entries.slice(0, shownEntries).map((entry) => itemFor(entry));
			// After the matches, so Enter picks a match
			return !allowsUnlisted || typed === '' || found.some(({ label: name }) => name === typed)
				? found
				: [...found, { id: typed, label: typed }];
		},
	};
	const shown = !editing && value !== undefined;
	return (
		<Field label={label} isLabelHidden={isLabelHidden} inputID={id} width="100%">
			<div
				ref={wrapper}
				{...stylex.props(styles.wrapper, isDisabled && styles.disabled)}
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
					isDisabled={isDisabled}
					renderItem={(item) => (
						<span {...stylex.props(styles.item)}>
							<EntryName name={item.label} ranges={item.ranges} />
							{item.detail !== undefined && <span {...stylex.props(styles.detail)}> {item.detail}</span>}
						</span>
					)}
					debounceMs={0}
					hasEntriesOnFocus
					emptySearchText={emptyText}
					inputXStyle={shown ? styles.hidden : undefined}
				/>
				{value !== undefined && !isDisabled && (
					<IconButton
						label={`Clear ${label.toLowerCase()}`}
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

type PickerItem = SearchableItem & { readonly ranges?: number[] | undefined; readonly detail?: string | undefined };

function itemFor({ id, name, detail }: PickableEntry, matched: readonly number[] = []): PickerItem {
	return { id, label: name, detail, ranges: matched.length > 0 ? matchRanges(matched) : undefined };
}

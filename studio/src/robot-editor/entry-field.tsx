// The Robot editor's field for a part's entry, completing the names of Pose3d entries in the shown source
import { type SearchableItem, type SearchSource, Typeahead } from '@astryxdesign/core/Typeahead';
import { useEntries } from '@/data/data-store';

/** How many entries are listed at once, searching narrows them */
const shownEntries = 50;

export function EntryField({
	value,
	onChange,
}: {
	value: string | undefined;
	onChange: (entry: string | undefined) => void;
}) {
	const poses = useEntries()
		.filter(({ type }) => type === 'struct:Pose3d')
		.map(({ name }): SearchableItem => ({ id: name, label: name }));
	const source: SearchSource = {
		bootstrap: () => poses.slice(0, shownEntries),
		search: (query) => {
			const typed = query.trim();
			const search = typed.toLowerCase();
			const found = poses.filter(({ id }) => id.toLowerCase().includes(search)).slice(0, shownEntries);
			// An entry that isn't in the source can still be named, ex. one the robot code doesn't log yet. It's after the
			// matches, so Enter picks a match.
			return typed === '' || found.some(({ id }) => id === typed)
				? found
				: [...found, { id: typed, label: `Use ${typed}` }];
		},
	};
	return (
		<Typeahead
			label="Linked log entry"
			size="sm"
			width="100%"
			placeholder="/Robot/Arm/Position"
			searchSource={source}
			debounceMs={0}
			hasEntriesOnFocus
			hasClear
			emptySearchText="Type an entry's name, the shown source has no Pose3d entries"
			value={value === undefined ? null : { id: value, label: value }}
			onChange={(item) => onChange(item?.id)}
		/>
	);
}

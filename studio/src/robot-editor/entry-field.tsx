// The Robot editor's field for a part's entry, completing the names of entries in the shown source that can move it
import { type Entry, useEntries } from '@/data/data-store';
import { EntryPicker } from '@/entries/entry-picker';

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
	const entries = useEntries()
		.filter((entry) => accepts(entry))
		.map(({ name, type }) => ({ id: name, name, type }));
	return (
		<EntryPicker
			label="Linked log entry"
			value={value}
			entries={entries}
			placeholder="/Robot/Arm/Position"
			emptyText="Type an entry's name, the shown source has none that can move it"
			allowsUnlisted
			onChange={onChange}
		/>
	);
}

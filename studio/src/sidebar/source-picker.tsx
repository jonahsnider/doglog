// Picks one of the window's visible sources. Used in extensions, see the extension-ui spec.
import { Selector } from '@astryxdesign/core/Selector';
import { sourceId, useSources, visibleSources } from '@/data/source-store';
import { SourceIcon } from '@/sidebar/source-icon';
import { sourceLabels } from '@/sidebar/source-labels';

export function SourcePicker({
	label,
	isLabelHidden = false,
	value,
	isDisabled = false,
	onChange,
}: {
	label: string;
	isLabelHidden?: boolean | undefined;
	/** The picked source's ID */
	value: string | undefined;
	isDisabled?: boolean | undefined;
	onChange: (id: string) => void;
}) {
	const sources = visibleSources(useSources());
	return (
		<Selector
			label={label}
			isLabelHidden={isLabelHidden}
			size="sm"
			width="100%"
			isDisabled={isDisabled}
			placeholder="Choose a source"
			emptyText="Open a log or connect to a robot"
			value={sources.some((source) => sourceId(source) === value) ? value : undefined}
			options={sources.map((source) => {
				const { name, detail } = sourceLabels(source);
				return { value: sourceId(source), label: name, description: detail, icon: <SourceIcon source={source} /> };
			})}
			onChange={onChange}
		/>
	);
}

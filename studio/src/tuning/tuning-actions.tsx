import { Button } from '@astryxdesign/core/Button';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import type { useSuggestions } from './suggestions';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { use } from 'react';
import { WidgetBindingsContext } from '@/entries/drag';
import { toastManager } from '@/components/toast';
import type { WidgetProps } from '@/widgets/widget-type';
import type { TuningValues } from './history';
import { changedValues, defaultValue, type Tunable, type TunableValue } from './tunables';

async function copyChanges(tunables: readonly Tunable[]) {
	const text = changedValues(tunables);
	if (!text) {
		toastManager.add({
			title: 'No changes to copy',
			description: 'Only applied values with a known code default can be compared.',
		});
		return;
	}
	try {
		await navigator.clipboard.writeText(text);
		toastManager.add({ type: 'success', title: 'Copied changes' });
	} catch {
		toastManager.add({ type: 'error', title: 'Couldn’t copy changes' });
	}
}

export function TuningActions({
	suggestions,
	tunables,
	bindings,
	last,
	restore,
}: {
	suggestions: ReturnType<typeof useSuggestions>;
	tunables: readonly Tunable[];
	bindings: WidgetProps['bindings'];
	last: TuningValues | undefined;
	restore: (pick: (tunable: Tunable) => TunableValue | undefined) => void;
}) {
	const widget = use(WidgetBindingsContext);
	return (
		<MoreMenu
			label="Tuning actions"
			presentation="adaptive"
			size="sm"
			alignment="start"
			items={[
				...(suggestions.length > 1 ? [{ label: 'Recommendations', items: suggestions }] : suggestions),
				{
					label: 'Copy changes',
					description: 'Applied values that differ from code',
					onClick: () => void copyChanges(tunables),
				},
				{
					label: 'Revert last changes',
					description: 'Stage the previous values',
					isDisabled: !last,
					onClick: () => restore(({ entry }) => last?.[entry.name]),
				},
				{
					label: 'Reset to code',
					description: 'Stage all known defaults',
					isDisabled: !tunables.some((tunable) => tunable.mutable && defaultValue(tunable) !== undefined),
					onClick: () => restore(defaultValue),
				},
				...bindings.flatMap((binding) =>
					binding.name.endsWith('/*') && widget && !widget.locked
						? [{ label: `Stop tuning ${binding.name.slice(0, -2)}`, onClick: () => widget.remove(binding.id) }]
						: [],
				),
			]}
		/>
	);
}

export function Recommendations({ suggestions }: { suggestions: ReturnType<typeof useSuggestions> }) {
	const [first] = suggestions;
	if (!first) {
		return null;
	}
	if (suggestions.length === 1) {
		return <Button variant="ghost" label={first.label} onClick={first.onClick} className="capture-invisible" />;
	}
	return (
		<DropdownMenu
			presentation="adaptive"
			button={{ variant: 'ghost', label: `Recommendations (${suggestions.length})`, className: 'capture-invisible' }}
			items={suggestions}
			alignment="center"
		/>
	);
}

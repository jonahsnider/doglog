import type { WidgetOption } from '@/widgets/widget-type';

/** The Auto choice's value in the controls, no choice has an empty ID */
export const auto = '';

/** An option picked from choices */
export type ChoiceOption = Extract<WidgetOption, { choices: readonly unknown[] }>;

/** An option's choices, after Auto when it can be inferred */
export function choicesWithAuto({ choices }: ChoiceOption, inferred: string | undefined): ChoiceOption['choices'] {
	if (inferred === undefined) {
		return choices;
	}
	const label = choices.find(({ id }) => id === inferred)?.label ?? inferred;
	return [{ id: auto, label: `Auto (${label})` }, ...choices];
}

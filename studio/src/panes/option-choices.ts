import type { WidgetOption } from '@/widgets/widget-type';

/** The Auto choice's value in the controls, no choice has an empty ID */
export const auto = '';

/** An option picked from choices */
export type ChoiceOption = Extract<WidgetOption, { choices: readonly unknown[] }>;

/** An option's choices, with the picked one even when it's not one of them, ex. a field from a missing extension */
export function optionChoices(
	{ choices, moreChoices }: ChoiceOption,
	picked: string | undefined,
	more = moreChoices?.get() ?? [],
) {
	const all = [...choices, ...more];
	return picked === undefined || all.some(({ id }) => id === picked) ? all : [...all, { id: picked, label: picked }];
}

/** An option's choices, after Auto when it can be inferred */
export function choicesWithAuto(
	option: ChoiceOption,
	inferred: string | undefined,
	picked: string | undefined,
	more?: ChoiceOption['choices'],
): ChoiceOption['choices'] {
	const choices = optionChoices(option, picked, more);
	if (inferred === undefined) {
		return choices;
	}
	const label = choices.find(({ id }) => id === inferred)?.label ?? inferred;
	return [{ id: auto, label: `Auto (${label})` }, ...choices];
}

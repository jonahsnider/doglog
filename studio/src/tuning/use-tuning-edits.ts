import { useState } from 'react';
import { fitsTunable, currentValue, sameTunableValue, type Tunable, type TunableValue, type Draft } from './tunables';
/** Staged values, with the robot's value when each was staged */
type Staged = Readonly<Record<string, { value: TunableValue; base: TunableValue | undefined }>>;

export function without<T>(record: Readonly<Record<string, T>>, key: string): Readonly<Record<string, T>> {
	const { [key]: _, ...rest } = record;
	return rest;
}

/** Stage a value, or unstage it if it's what the robot has */
export function stage(current: Staged, tunable: Tunable, value: TunableValue): Staged {
	const rest = without(current, tunable.entry.name);
	const base = currentValue(tunable);
	return sameTunableValue(value, base) ? rest : { ...rest, [tunable.entry.name]: { value, base } };
}

export function useTuningEdits(
	tunables: readonly Tunable[],
	values: Readonly<Record<string, TunableValue | undefined>>,
) {
	const [staged, setStaged] = useState<Staged>({});
	const [drafts, setDrafts] = useState<Readonly<Record<string, Draft>>>({});
	// Disconnects keep the last entries, but a removed or read-only topic must lose its drafts.
	const editable = new Map(
		tunables.filter((tunable) => tunable.mutable).map((tunable) => [tunable.entry.name, tunable]),
	);
	const removed = Object.keys(drafts).filter((name) => !editable.has(name));
	if (removed.length > 0) {
		setDrafts(removed.reduce((rest, name) => without(rest, name), drafts));
	}
	// Stop staging values that the robot already has, including changes made by teammates.
	const settled = Object.keys(staged).filter((name) => {
		const tunable = editable.get(name);
		return (
			!tunable || !fitsTunable(tunable, staged[name]!.value) || sameTunableValue(staged[name]!.value, values[name])
		);
	});
	if (settled.length > 0) {
		setStaged(settled.reduce((rest, name) => without(rest, name), staged));
	}
	const restore = (pick: (tunable: Tunable) => TunableValue | undefined) => {
		let next = staged;
		let inputs = drafts;
		for (const tunable of tunables) {
			const value = pick(tunable);
			if (tunable.mutable && fitsTunable(tunable, value)) {
				next = stage(next, tunable, value);
				inputs = without(inputs, tunable.entry.name);
			}
		}
		setDrafts(inputs);
		setStaged(next);
	};
	return { staged, setStaged, drafts, setDrafts, restore };
}

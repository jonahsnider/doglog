import type { DataSet } from './data-set';
import type { Entry } from './data-store';
import { createSamples, findEntry } from './samples';

/** Dashboard variables are constant inputs for a whole source, separate from recorded entries. */
export function formulaVariables(data: DataSet, variables: ReadonlyMap<string, unknown>) {
	const inputs = new Map<string, Entry>();
	for (const [key, value] of variables) {
		if (
			!(typeof value === 'number' && Number.isFinite(value)) &&
			typeof value !== 'boolean' &&
			typeof value !== 'string'
		) {
			continue;
		}
		const name = `/Variables/${key}`;
		const previous = data.variables.get(name);
		if (previous && previous.samples.value(0) === value) {
			inputs.set(name, previous);
			continue;
		}
		const kind = typeof value === 'number' ? 'number' : typeof value === 'string' ? 'string' : 'boolean';
		const samples = createSamples(kind);
		samples.push(data.start ?? 0, value);
		inputs.set(name, {
			name,
			kind,
			type: kind === 'number' ? 'double' : kind,
			metadata: {},
			get samples() {
				// A source can start later, shift, or drop its oldest live samples.
				const start = data.start ?? 0;
				if (samples.timestamps[0] !== start) {
					samples.timestamps[0] = start;
					samples.rewrites++;
				}
				return samples;
			},
		});
	}
	return inputs;
}

/** For editor suggestions, validation and previews. Real entries keep their names. */
export function formulaEntries(
	data: DataSet,
	entries: ReadonlyMap<string, Entry> = data.entries,
): ReadonlyMap<string, Entry> {
	if (data.variables.size === 0) {
		return entries;
	}
	const inputs = new Map(entries);
	for (const [name, variable] of data.variables) {
		if (!findEntry(entries, name)) {
			inputs.set(name, variable);
		}
	}
	return inputs;
}

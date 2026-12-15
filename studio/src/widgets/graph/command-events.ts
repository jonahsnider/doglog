type CommandEvent =
	| { id: number; time: number; name: string; parent: number | undefined; requirements: string[] }
	| { id: number; time: number; outcome: string };

function integer(field: string | undefined) {
	return field !== undefined && /^\d+$/u.test(field) && Number.isSafeInteger(Number(field))
		? Number(field)
		: Number.NaN;
}

// DogLogCommands writes a string array so names need no escaping. Reject malformed batches atomically.
export function commandEvents(value: unknown, timestamp: number): CommandEvent[] {
	if (!Array.isArray(value) || value[0] !== 'DogLog/Commands/1' || !value.every((field) => typeof field === 'string')) {
		return [];
	}
	const fields: string[] = value;
	const clock = integer(fields[1]);
	const events: CommandEvent[] = [];
	let i = 2;
	while (i < fields.length) {
		const kind = fields[i++];
		const id = integer(fields[i++]);
		const age = clock - integer(fields[i++]);
		if (!id || !(age >= 0)) {
			return [];
		}
		const time = timestamp - age;
		switch (kind) {
			case 'start': {
				const name = fields[i++];
				const parent = integer(fields[i++]);
				const count = integer(fields[i++]);
				if (name === undefined || !Number.isFinite(parent) || !(count <= fields.length - i)) {
					return [];
				}
				events.push({ id, time, name, parent: parent || undefined, requirements: fields.slice(i, i + count) });
				i += count;
				break;
			}
			case 'interrupted': {
				const by = fields[i++];
				const other = integer(fields[i++]);
				if (by === undefined || !Number.isFinite(other)) {
					return [];
				}
				events.push({ id, time, outcome: `Interrupted by ${by}${other ? ` #${other}` : ''}` });
				break;
			}
			case 'completed':
			case 'canceled':
			case 'error':
				events.push({
					id,
					time,
					outcome: { completed: 'Completed', canceled: 'Canceled', error: 'Ended with error' }[kind],
				});
				break;
			default:
				return [];
		}
	}
	return events;
}

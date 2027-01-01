export type Rule = [string, readonly string[]];

export function under(name: string, root: string) {
	return name === root || name.startsWith(`${root}/`);
}

/** Resolve upstream folders first. Leave out cycles, including ones formed across extensions. */
export function orderAliases(rules: readonly Rule[]): Rule[] {
	const pending = new Map<string, Rule>();
	for (const rule of rules) {
		if (!pending.has(rule[0])) {
			pending.set(rule[0], rule);
		}
	}
	const ordered: Rule[] = [];
	while (pending.size > 0) {
		const count = pending.size;
		for (const [name, rule] of pending) {
			if (rule[1].some((input) => [...pending.keys()].some((other) => under(input, other) || under(other, input)))) {
				continue;
			}
			ordered.push(rule);
			pending.delete(name);
		}
		if (pending.size === count) {
			break;
		}
	}
	return ordered;
}

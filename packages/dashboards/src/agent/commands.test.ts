import { expect, test } from 'vite-plus/test';
import * as z from 'zod';
import { platformCommands } from './commands.ts';

test.each(['web', 'desktop'] as const)('%s commands describe every top-level parameter', (platform) => {
	const missing: string[] = [];
	for (const { name, input } of platformCommands(platform)) {
		const schema = z.toJSONSchema(input, { io: 'input' });
		for (const [key, property] of Object.entries(schema.properties ?? {})) {
			if (typeof property === 'boolean' || !property.description?.trim()) {
				missing.push(`${name}.${key}`);
			}
		}
	}
	expect(missing).toEqual([]);
});

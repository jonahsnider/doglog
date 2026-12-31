// Writes the agent commands' schemas to `src-tauri/agent-api.json`, which the desktop app embeds so `doglog --help` and
// the MCP server's tool list work without a window. `--check` fails instead if the file is out of date.
import { readFile, writeFile } from 'node:fs/promises';
import * as z from 'zod';
import { agentApiVersion, agentInstructions, platformCommands } from '@doglog/dashboards/agent/commands';

const path = new URL('../src-tauri/agent-api.json', import.meta.url);

const api = {
	apiVersion: agentApiVersion,
	instructions: agentInstructions,
	// oxlint-disable-next-line oxc/no-map-spread -- Only commands that return something have an output schema
	commands: platformCommands('desktop').map(
		({ name, title, description, input, output, annotations, bridge, capture }) => ({
			name,
			title,
			description,
			inputSchema: z.toJSONSchema(input, { io: 'input' }),
			...(output && { outputSchema: z.toJSONSchema(output, { io: 'output' }) }),
			annotations,
			bridge,
			capture,
		}),
	),
};
const json = `${JSON.stringify(api, undefined, '\t')}\n`;

if (process.argv.includes('--check')) {
	if ((await readFile(path, 'utf8')) !== json) {
		throw new Error('src-tauri/agent-api.json is out of date, run `pnpm agent:schema`');
	}
} else {
	await writeFile(path, json);
}

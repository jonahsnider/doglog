// Offers agent commands to the browser's agent with WebMCP, https://webmachinelearning.github.io/webmcp/
import * as z from 'zod';
import type { ToolHints } from '@doglog/dashboards/agent/schemas';
import { type AgentReply, availableCommands, runAgentCommand } from '@/agent/registry';

/** The parts of WebMCP's `ModelContext` Studio uses */
type WebMcpTool = {
	name: string;
	title: string;
	description: string;
	inputSchema: object;
	annotations: ToolHints & {
		effectHint: 'none' | 'modifies' | 'consequential';
		outputTrustHint: 'untrusted';
		audienceHint: 'user';
	};
	outputSchema?: object;
	execute: (input: object) => Promise<unknown>;
};
type ModelContext = { registerTool: (tool: WebMcpTool) => Promise<void> };

/** A reply as an MCP tool result, like the desktop MCP server sends, see the agent-control spec's command results */
function toolResult({ summary, result }: AgentReply) {
	return {
		content: [{ type: 'text', text: summary }, ...(result ? [{ type: 'text', text: JSON.stringify(result) }] : [])],
		...(result && { structuredContent: result }),
	};
}

declare global {
	interface Document {
		/** Only in browsers with WebMCP */
		readonly modelContext?: ModelContext;
	}
}

export function* webMcpTools(): Generator<WebMcpTool> {
	for (const { name, title, description, input, output, annotations } of availableCommands) {
		yield {
			name,
			title,
			description,
			annotations: {
				...annotations,
				effectHint: annotations.readOnlyHint
					? 'none'
					: annotations.destructiveHint || annotations.openWorldHint
						? 'consequential'
						: 'modifies',
				outputTrustHint: 'untrusted',
				audienceHint: 'user',
			},
			inputSchema: z.toJSONSchema(input, { io: 'input' }),
			...(output && { outputSchema: z.toJSONSchema(output, { io: 'output' }) }),
			execute: async (args) => toolResult(await runAgentCommand(name, args)),
		};
	}
}

/** Offer every command to the browser's agent, for this tab only. Does nothing in browsers without WebMCP. */
export function registerWebMcpTools(): void {
	const { modelContext } = document;
	if (!modelContext) {
		return;
	}

	for (const tool of webMcpTools()) {
		void modelContext.registerTool(tool);
	}
}

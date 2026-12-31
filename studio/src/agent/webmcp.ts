// Offers agent commands to the browser's agent with WebMCP, https://webmachinelearning.github.io/webmcp/
import * as z from 'zod';
import { type AgentReply, availableCommands, runAgentCommand } from '@/agent/registry';

/** The parts of WebMCP's `ModelContext` Studio uses */
type ModelContext = {
	registerTool: (tool: {
		name: string;
		title: string;
		description: string;
		inputSchema: object;
		outputSchema?: object;
		execute: (input: object) => Promise<unknown>;
	}) => Promise<void>;
};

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

/** Offer every command to the browser's agent, for this tab only. Does nothing in browsers without WebMCP. */
export function registerWebMcpTools(): void {
	const { modelContext } = document;
	if (!modelContext) {
		return;
	}

	for (const { name, title, description, input, output } of availableCommands) {
		void modelContext.registerTool({
			name,
			title,
			description,
			inputSchema: z.toJSONSchema(input, { io: 'input' }),
			...(output && { outputSchema: z.toJSONSchema(output, { io: 'output' }) }),
			execute: async (args) => toolResult(await runAgentCommand(name, args)),
		});
	}
}

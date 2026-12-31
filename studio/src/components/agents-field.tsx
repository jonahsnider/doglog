import { Button } from '@astryxdesign/core/Button';
import { Code } from '@astryxdesign/core/Code';
import { CodeBlock } from '@astryxdesign/core/CodeBlock';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Text } from '@astryxdesign/core/Text';
import { ClaudeCode, CodexLight, CursorLight, GoogleAntigravity, VisualStudioCode } from '@ridemountainpig/svgl-react';
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';
import { CloudMcpSetup } from '@/components/cloud-agents-field';
import { toastManager } from '@/components/toast';
import { DownloadButton } from '@/desktop/download-button';
import { isMobileDevice } from '@/lib/mobile-layout';
import './agents-field.css';

const agentIcons = {
	'antigravity-cli': GoogleAntigravity,
	'claude-code': ClaudeCode,
	codex: CodexLight,
	cursor: CursorLight,
	'vs-code': VisualStudioCode,
};

/** A coding agent on this computer that Studio can add its MCP server to */
interface Agent {
	id: keyof typeof agentIcons;
	name: string;
}

type Connection = 'cli' | 'local' | 'remote';

/**
 * Setting to connect agents, one way at a time so it isn't a wall of buttons and configs. The web app has no `doglog`
 * command or MCP server, and browser agents get WebMCP without any setup. `cliInstalled` is undefined where the app
 * installs the command itself.
 */
export function AgentsField({ cliInstalled }: { cliInstalled?: boolean }) {
	// The web app's other choices only offer the desktop app
	const [connection, setConnection] = useState<Connection>(STUDIO_DESKTOP ? 'cli' : 'remote');
	return (
		<VStack gap={3} hAlign="start">
			<Text type="label">AI agents</Text>
			<SegmentedControl
				label="Connect with"
				size="sm"
				value={connection}
				onChange={(value) => setConnection(value === 'local' || value === 'remote' ? value : 'cli')}
			>
				<SegmentedControlItem value="cli" label="CLI" />
				<SegmentedControlItem value="local" label="Local MCP" />
				<SegmentedControlItem value="remote" label="Remote MCP" />
			</SegmentedControl>
			{/* Keep MCP data loaded while another connection is selected. */}
			{STUDIO_DESKTOP ? (
				<>
					{connection === 'cli' && <CommandSetup cliInstalled={cliInstalled} />}
					<StudioMcpSetup active={connection === 'local'} cliInstalled={cliInstalled} />
				</>
			) : (
				connection !== 'remote' && <NeedsDesktop />
			)}
			<CloudMcpSetup active={connection === 'remote'} />
		</VStack>
	);
}

function NeedsDesktop() {
	return (
		<>
			<Text type="supporting" color="secondary">
				Agents on your computer, like Claude Code and Codex, work with Studio through the desktop app.
			</Text>
			{/* Phones and tablets can't run the desktop app */}
			{!isMobileDevice() && <DownloadButton size="sm" />}
		</>
	);
}

// Also when `doglog` opens another copy of Studio, ex. one that was moved
const installFirst = (
	<>
		Use the button above to install the <Code size="inherit">doglog</Code> command first.
	</>
);

function CommandSetup({ cliInstalled }: { cliInstalled?: boolean }) {
	return (
		<Text type="supporting" color="secondary">
			For agents that run terminal commands, like coding agents on this computer.{' '}
			{cliInstalled === false ? (
				installFirst
			) : (
				<>
					Tell your agent to run <Code size="inherit">doglog --help</Code> to learn the commands.
				</>
			)}
		</Text>
	);
}

/** Adds Studio's MCP server to coding agents, which needs the `doglog` command */
function StudioMcpSetup({ active, cliInstalled }: { active: boolean; cliInstalled?: boolean }) {
	const [agents, setAgents] = useState<Agent[]>();
	// Null when the `doglog` command isn't installed
	const [config, setConfig] = useState<string | null>();

	useEffect(() => {
		if (cliInstalled === false) {
			return;
		}
		void invoke<Agent[]>('mcp_agents').then(setAgents);
		void invoke<string | null>('mcp_config').then(setConfig);
	}, [cliInstalled]);

	if (!active) {
		return null;
	}

	const description = "For agents on this computer that can't run terminal commands.";
	if (config === null || cliInstalled === false) {
		return (
			<Text type="supporting" color="secondary">
				{description} {installFirst}
			</Text>
		);
	}

	if (agents === undefined || config === undefined) {
		return null;
	}

	return (
		<VStack gap={2} width="100%">
			{agents.length > 0 && (
				<HStack wrap="wrap" gap={2}>
					{agents.map((agent) => (
						<AddAgentButton key={agent.id} agent={agent} />
					))}
				</HStack>
			)}
			<Text type="supporting" color="secondary">
				{description} Add Studio to others with this MCP config:
			</Text>
			<CodeBlock code={config} language="json" hasLanguageLabel={false} size="sm" width="100%" />
		</VStack>
	);
}

function AddAgentButton({ agent }: { agent: Agent }) {
	const Icon = agentIcons[agent.id];

	async function add() {
		try {
			await invoke('install_mcp', { agent: agent.id });
			// Cursor asks to confirm in its own window
			if (agent.id !== 'cursor') {
				toastManager.add({ type: 'success', title: `Added Studio to ${agent.name}` });
			}
		} catch (error) {
			toastManager.add({ type: 'error', title: `Couldn't add Studio to ${agent.name}`, description: String(error) });
		}
	}

	return (
		<Button
			label={`Add to ${agent.name}`}
			size="sm"
			icon={<Icon aria-hidden="true" data-agent-icon />}
			clickAction={add}
		/>
	);
}

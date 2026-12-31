import { Button } from '@astryxdesign/core/Button';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { ClaudeAI, CursorLight, VisualStudioCode } from '@ridemountainpig/svgl-react';
import { useQuery } from 'convex/react';
import { CopyField } from '@/components/copy-field';
import { api } from '../../../cloud/convex/_generated/api.js';
import './agents-field.css';

// The same name as Studio's own MCP server
const serverName = 'doglog';

/** Adds Cloud's hosted MCP server to agents, see the cloud-mcp spec. Agents ask to sign in when they connect. */
export function CloudMcpSetup({ active }: { active: boolean }) {
	const url = useQuery(api.agents.serverUrl);
	if (!active || url === undefined) {
		return null;
	}

	const cursorLink = `cursor://anysphere.cursor-deeplink/mcp/install?name=${serverName}&config=${encodeURIComponent(btoa(JSON.stringify({ url })))}`;
	const vsCodeLink = `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: serverName, type: 'http', url }))}`;
	// Claude's documented install link for a custom connector, it opens the Add custom connector dialog filled in. On
	// Team and Enterprise plans only an Owner can add one, so the URL below stays for them.
	const claudeLink = `https://claude.ai/customize/connectors?${new URLSearchParams({ modal: 'add-custom-connector', connectorName: 'DogLog', connectorUrl: url })}`;

	return (
		<VStack gap={2} width="100%">
			<HStack wrap="wrap" gap={2}>
				<Button
					label="Add to Claude"
					size="sm"
					href={claudeLink}
					icon={<ClaudeAI aria-hidden="true" data-agent-icon />}
				/>
				{/* The desktop app can only open web links */}
				{!STUDIO_DESKTOP && (
					<>
						<Button
							label="Add to Cursor"
							size="sm"
							href={cursorLink}
							icon={<CursorLight aria-hidden="true" data-agent-icon />}
						/>
						<Button
							label="Add to VS Code"
							size="sm"
							href={vsCodeLink}
							icon={<VisualStudioCode aria-hidden="true" data-agent-icon />}
						/>
					</>
				)}
			</HStack>
			<Text type="supporting" color="secondary">
				For agents anywhere, even with Studio closed. They work with your Cloud team, its runs, and its Cloud
				dashboards. Add others with this MCP server URL:
			</Text>
			<CopyField label="MCP server URL" value={url} />
		</VStack>
	);
}

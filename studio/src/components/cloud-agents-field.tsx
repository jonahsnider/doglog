import { Button } from '@astryxdesign/core/Button';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { ClaudeCode, CursorLight, VisualStudioCode } from '@ridemountainpig/svgl-react';
import { useConvexAuth, useQuery } from 'convex/react';
import { CopyField } from '@/components/copy-field';
import { api } from '../../../cloud/convex/_generated/api.js';
import './agents-field.css';

const serverName = 'doglog-cloud';

/** Setting to add Cloud's hosted MCP server to agents, for members of a Cloud team, see the cloud-mcp spec */
export function CloudAgentsField() {
	const { isAuthenticated } = useConvexAuth();
	const team = useQuery(api.teams.getMine, isAuthenticated ? {} : 'skip');
	const url = useQuery(api.agents.serverUrl, team ? {} : 'skip');
	if (!team || url === undefined) {
		return null;
	}

	const cursorLink = `cursor://anysphere.cursor-deeplink/mcp/install?name=${serverName}&config=${encodeURIComponent(btoa(JSON.stringify({ url })))}`;
	const vsCodeLink = `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: serverName, type: 'http', url }))}`;

	return (
		<VStack gap={2}>
			<Text type="label">Agents with DogLog Cloud</Text>
			{/* The desktop app can only open web links */}
			{!STUDIO_DESKTOP && (
				<HStack wrap="wrap" gap={2}>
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
				</HStack>
			)}
			<Text type="supporting" color="secondary">
				Let agents work with your team’s runs and Cloud dashboards, even with Studio closed. Add this MCP server to your
				agent:
			</Text>
			<CopyField label="MCP server URL" value={url} />
			<HStack gap={1.5} vAlign="center">
				<ClaudeCode aria-hidden="true" data-agent-icon width={14} height={14} />
				<Text type="supporting" color="secondary">
					Claude Code
				</Text>
			</HStack>
			<CopyField label="Claude Code command" value={`claude mcp add --transport http ${serverName} ${url}`} />
		</VStack>
	);
}

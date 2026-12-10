import { Button } from '@astryxdesign/core/Button';
import { Center } from '@astryxdesign/core/Center';
import { Spinner } from '@astryxdesign/core/Spinner';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useConvexAuth, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import CheckIcon from 'lucide-react/icons/check';
import LinkIcon from 'lucide-react/icons/link';
import ShieldAlertIcon from 'lucide-react/icons/shield-alert';
import UsersIcon from 'lucide-react/icons/users';
import XIcon from 'lucide-react/icons/x';
import { useState } from 'react';
import { AgentConsent } from '@/cloud/agent-consent';
import { CloudSignIn } from '@/cloud/sign-in';
import { BackToDashboards, PageEmptyState } from '@/components/page-empty-state';
import { api } from '../../../cloud/convex/_generated/api.js';

// The hosted MCP server's consent page, see the cloud-mcp spec. Cloud sends people here with `?request=<id>` when an
// agent connects. Read from the URL directly, since the router would parse values that look like numbers.

type Team = NonNullable<FunctionReturnType<typeof api.teams.getMine>>;

export const Route = createFileRoute('/connect-agent')({
	component: ConnectAgent,
});

function ConnectAgent() {
	// Another site could frame the page to trick people into approving, so it only works on its own
	if (window.top !== window.self) {
		return (
			<PageEmptyState
				icon={<ShieldAlertIcon />}
				title="Open this page in its own tab"
				description="Agents can only be connected from DogLog Studio itself."
			/>
		);
	}
	return <SignedInConsent />;
}

function SignedInConsent() {
	const { isLoading, isAuthenticated } = useConvexAuth();
	const team = useQuery(api.teams.getMine, isAuthenticated ? {} : 'skip');
	const [requestId] = useState(() => new URLSearchParams(location.search).get('request'));

	if (isLoading || (isAuthenticated && team === undefined)) {
		return (
			<Center height="100%" role="status">
				<Spinner size="lg" label={isLoading ? 'Checking Cloud sign-in…' : 'Loading your team…'} />
			</Center>
		);
	}
	if (!isAuthenticated || team === undefined) {
		return <CloudSignIn description="Sign in to connect an agent to your team" />;
	}
	if (team === null) {
		return <NeedsTeam />;
	}
	if (requestId === null || requestId === '') {
		return (
			<PageEmptyState
				icon={<LinkIcon />}
				title="Connect from your agent"
				description="Add DogLog Cloud to your agent from Settings. It opens this page when it connects."
				actions={<BackToDashboards />}
			/>
		);
	}
	return <Approve requestId={requestId} team={team} />;
}

function NeedsTeam() {
	const navigate = useNavigate();
	return (
		<PageEmptyState
			icon={<UsersIcon />}
			title="Join a team to connect an agent"
			description="Agents work with your team’s runs and dashboards. Create or join a team, then connect the agent again."
			actions={<Button label="Go to Cloud" variant="primary" onClick={() => void navigate({ to: '/cloud' })} />}
		/>
	);
}

function Approve({ requestId, team }: { requestId: string; team: Team }) {
	const request = useQuery(api.agents.getAuthRequest, { requestId });
	const [approved, setApproved] = useState<boolean>();

	if (approved === false) {
		return <PageEmptyState icon={<XIcon />} title="Agent not connected" description="You can close this tab." />;
	}
	if (approved === true) {
		return (
			<PageEmptyState
				icon={<CheckIcon />}
				title="Agent connected"
				description="Go back to your agent. You can disconnect it anytime from the Cloud page."
			/>
		);
	}
	if (request === undefined) {
		return (
			<Center height="100%" role="status">
				<Spinner size="lg" label="Loading…" />
			</Center>
		);
	}
	if (request === null || request.status !== 'pending') {
		return (
			<PageEmptyState
				icon={<LinkIcon />}
				title="This link expired"
				description="Connect again from your agent."
				actions={<BackToDashboards />}
			/>
		);
	}
	return <AgentConsent requestId={requestId} request={request} team={team} onDone={setApproved} />;
}

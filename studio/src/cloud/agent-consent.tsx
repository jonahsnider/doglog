// The Connect an agent page's consent step, see `routes/connect-agent.tsx`
import { Icon } from '@astryxdesign/core/Icon';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Center } from '@astryxdesign/core/Center';
import { InfoTip } from '@astryxdesign/core/InfoTip';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { RadioList, RadioListItem } from '@astryxdesign/core/RadioList';
import { Heading, Text } from '@astryxdesign/core/Text';
import { colorVars, radiusVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useAction } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { ConvexError } from 'convex/values';
import ArrowLeftRightIcon from 'lucide-react/icons/arrow-left-right';
import { useState } from 'react';
import { api } from '../../../cloud/convex/_generated/api.js';
import { AgentIcon } from './agent-icon';

type Team = FunctionReturnType<typeof api.teams.getMine>;
type AuthRequest = NonNullable<FunctionReturnType<typeof api.agents.getAuthRequest>>;

const styles = stylex.create({
	scroll: { height: '100%', overflowY: 'auto' },
	balance: { textWrap: 'balance' },
	agentTile: {
		display: 'grid',
		placeItems: 'center',
		width: 56,
		height: 56,
		borderRadius: radiusVars['--radius-container'],
		backgroundColor: colorVars['--color-background-muted'],
		color: colorVars['--color-text-primary'],
	},
	linked: { color: colorVars['--color-text-secondary'] },
});

function errorMessage(cause: unknown, fallback: string): string {
	return cause instanceof ConvexError && typeof cause.data === 'string' ? cause.data : fallback;
}

/** Asks to connect an agent, in a centered column like Cloud sign-in's */
export function AgentConsent({
	requestId,
	request,
	team,
	onDone,
}: {
	requestId: string;
	request: AuthRequest;
	team: Team;
	onDone: (approved: boolean) => void;
}) {
	const authorize = useAction(api.agents.authorize);
	const authorizeAsTeam = useAction(api.agents.authorizeAsTeam);
	const [actsAs, setActsAs] = useState<'member' | 'team'>('member');
	const [pending, setPending] = useState<'connect' | 'cancel'>();
	const [error, setError] = useState<string>();
	const { clientName } = request;
	const encrypted = team !== null && team.secretCheck !== null;
	const reaches = encrypted ? 'runs' : 'runs, dashboards, and robot projects';
	let reach = 'It will act as you, so it can create or join a team for you.';
	if (team !== null && actsAs === 'team') {
		reach = `Everyone on the team can use it to view and change the team’s ${reaches}.`;
	} else if (team?.role === 'admin') {
		reach = `It will act as you, viewing and changing the team’s ${reaches}, and managing its members${encrypted ? '' : ', invites, and storage'}.`;
	} else if (team !== null) {
		reach = `It will act as you, viewing and changing the team’s ${reaches}.`;
	}

	async function decide(approve: boolean) {
		setError(undefined);
		setPending(approve ? 'connect' : 'cancel');
		try {
			const args = { requestId, approve };
			const { redirectUrl } = await (approve && actsAs === 'team' ? authorizeAsTeam(args) : authorize(args));
			onDone(approve);
			if (redirectUrl !== null) {
				location.assign(redirectUrl);
			}
		} catch (cause) {
			setError(errorMessage(cause, 'Couldn’t connect the agent. Try again.'));
			setPending(undefined);
		}
	}

	return (
		<div data-page-scroll {...stylex.props(styles.scroll)}>
			<Center minHeight="100%" padding={6}>
				<VStack gap={6} width="100%" maxWidth={400}>
					<VStack gap={3} hAlign="center">
						<HStack gap={3} vAlign="center">
							<img src="/logo.svg" alt="" width={56} height={56} />
							<Icon icon={ArrowLeftRightIcon} size="md" xstyle={styles.linked} />
							<div {...stylex.props(styles.agentTile)}>
								<AgentIcon name={clientName ?? ''} size="lg" />
							</div>
						</HStack>
						<VStack gap={2} hAlign="center">
							<Heading level={1} justify="center" xstyle={styles.balance}>
								Connect {clientName ?? 'an agent'} to {team?.name ?? 'DogLog Cloud'}?
								{clientName !== undefined && (
									<>
										{' '}
										<InfoTip
											label="About the agent’s name"
											content={`Agents choose their own names, so DogLog Cloud can’t confirm this is really ${clientName}. Connect only if you just started this from your agent.`}
										/>
									</>
								)}
							</Heading>
							<Text color="secondary" justify="center" xstyle={styles.balance}>
								{reach}
							</Text>
						</VStack>
					</VStack>
					{team?.role === 'admin' && (
						<RadioList
							label="Who will use it?"
							value={actsAs}
							onChange={(value) => setActsAs(value === 'team' ? 'team' : 'member')}
						>
							<RadioListItem value="member" label="Just me" description="It acts on your behalf" />
							<RadioListItem
								value="team"
								label={`Everyone on ${team.name}`}
								description="A shared agent, like a team chat bot"
							/>
						</RadioList>
					)}
					<VStack gap={2}>
						<Button
							label="Connect"
							variant="primary"
							size="lg"
							width="100%"
							isLoading={pending === 'connect'}
							isDisabled={pending !== undefined}
							onClick={() => void decide(true)}
						/>
						<Button
							label="Cancel"
							variant="ghost"
							size="lg"
							width="100%"
							isLoading={pending === 'cancel'}
							isDisabled={pending !== undefined}
							onClick={() => void decide(false)}
						/>
						{error !== undefined && <Banner status="error" role="alert" title={error} />}
					</VStack>
				</VStack>
			</Center>
		</div>
	);
}

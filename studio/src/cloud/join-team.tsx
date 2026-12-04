import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery } from 'convex/react';
import { ConvexError } from 'convex/values';
import { useState } from 'react';
import { api } from '../../../cloud/convex/_generated/api.js';

// Shown to a signed-in account without a team that opened an invite. With end-to-end encryption, the link's fragment
// has the team secret, which `SecretFromLink` keeps once the account joins.
export function JoinTeam({ invite }: { invite: string }) {
	const navigate = useNavigate();
	const preview = useQuery(api.invites.preview, { token: invite });
	const accept = useMutation(api.invites.accept);
	const [joining, setJoining] = useState(false);
	const [joinError, setJoinError] = useState<string>();

	async function join() {
		setJoinError(undefined);
		setJoining(true);
		try {
			await accept({ token: invite });
			await navigate({ to: '/cloud', search: {}, hash: true, replace: true });
		} catch (error) {
			setJoinError(
				error instanceof ConvexError && typeof error.data === 'string'
					? error.data
					: 'Couldn’t join the team. Try again.',
			);
		}
		setJoining(false);
	}

	if (preview === undefined) {
		return null;
	}
	return (
		<VStack gap={3} hAlign="start">
			{preview === null ? (
				<Banner
					status="warning"
					role="alert"
					title="This invite link is no longer valid. Ask a team admin for a new one."
				/>
			) : (
				<>
					<Text>You’re invited to join {preview.teamName}.</Text>
					<Button label="Join team" variant="primary" isLoading={joining} onClick={() => void join()} />
					{joinError !== undefined && <Banner status="error" role="alert" title={joinError} />}
				</>
			)}
		</VStack>
	);
}

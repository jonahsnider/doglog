import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { Text } from '@astryxdesign/core/Text';
import { useSelector } from '@tanstack/react-store';
import { useMutation, useQuery } from 'convex/react';
import { useState } from 'react';
import { CopyField } from '@/components/copy-field';
import { api } from '../../../cloud/convex/_generated/api.js';
import { ConfirmCloudDialog } from './confirm-cloud-action';
import { linkOrigin } from './deployment';
import { secretLink, teamCodecStore, teamSecretStore } from './team-secret';

export function InviteLink() {
	const token = useQuery(api.invites.getMine);
	const issue = useMutation(api.invites.issue);
	const revoke = useMutation(api.invites.revoke);
	const [creating, setCreating] = useState(false);
	const [createFailed, setCreateFailed] = useState(false);
	const [revoking, setRevoking] = useState(false);
	const codec = useSelector(teamCodecStore);
	const stored = useSelector(teamSecretStore);

	async function create() {
		setCreateFailed(false);
		setCreating(true);
		try {
			await issue();
		} catch {
			setCreateFailed(true);
		}
		setCreating(false);
	}

	// With end-to-end encryption, the link has the team secret, so joining gives the device it too
	const encrypted = typeof codec === 'object' && codec.encrypted;
	let link: string | undefined;
	if (typeof token === 'string' && encrypted && stored) {
		link = secretLink(linkOrigin, stored.secret, token);
	} else if (typeof token === 'string' && !encrypted) {
		const url = new URL('/cloud', linkOrigin);
		url.searchParams.set('invite', token);
		link = url.href;
	}

	if (codec === 'needs-secret') {
		return (
			<VStack gap={2}>
				<Text type="label">Your invite link</Text>
				<Text color="secondary">Add this device to your team to share its invite link, which has the team secret.</Text>
			</VStack>
		);
	}

	return (
		<VStack gap={2}>
			<Text type="label">Your invite link</Text>
			{token === undefined || (typeof token === 'string' && link === undefined) ? (
				<Text role="status" color="secondary">
					Loading your invite link…
				</Text>
			) : link === undefined ? (
				<VStack gap={2} hAlign="start">
					<Button label="Create invite link" isLoading={creating} onClick={() => void create()} />
					{createFailed && <Banner status="error" role="alert" title="Couldn’t create an invite link. Try again." />}
				</VStack>
			) : (
				<HStack vAlign="center" gap={2}>
					<StackItem size="fill">
						<CopyField label="Invite link" value={link} />
					</StackItem>
					<MoreMenu
						label="Invite link options"
						size="sm"
						alignment="end"
						items={[{ label: 'Revoke', onClick: () => setRevoking(true) }]}
					/>
					<ConfirmCloudDialog
						open={revoking}
						onOpenChange={setRevoking}
						label="Revoke"
						title="Revoke your invite link?"
						description="No one can join with this link anymore. You can create a new link afterward."
						failureMessage="Couldn’t revoke the invite link. Try again."
						destructive
						onConfirm={revoke}
					/>
				</HStack>
			)}
		</VStack>
	);
}

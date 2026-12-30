import { Icon } from '@astryxdesign/core/Icon';
import CloudOffIcon from 'lucide-react/icons/cloud-off';
import { PageEmptyState } from '@/components/page-empty-state';
import { LinkedRobots } from '@/cloud/linked-robots';
import { iosCloud } from '@/embed/mode';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Center } from '@astryxdesign/core/Center';
import { Divider } from '@astryxdesign/core/Divider';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { HStack, Layout, LayoutContent, VStack } from '@astryxdesign/core/Layout';
import { ListItem } from '@astryxdesign/core/List';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useAuthActions } from '@convex-dev/auth/react';
import { isMobileDevice } from '@/lib/mobile-layout';
import { linkSecret } from '@/cloud/team-secret';
import { createFileRoute, useLocation } from '@tanstack/react-router';
import { useConvexAuth, useMutation, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { ConvexError } from 'convex/values';
import LogOutIcon from 'lucide-react/icons/log-out';
import Trash2Icon from 'lucide-react/icons/trash-2';
import { type SubmitEvent, useState } from 'react';
import { OpenCloudLink, SecretFromLink } from '@/cloud/add-device';
import { ConfirmCloudAction } from '@/cloud/confirm-cloud-action';
import { ConnectedAgents } from '@/cloud/connected-agents';
import { InviteLink } from '@/cloud/invite-link';
import { JoinTeam } from '@/cloud/join-team';
import { CloudSignIn, displayNameMaxLength } from '@/cloud/sign-in';
import { SignInMethods } from '@/cloud/sign-in-methods';
import { TeamDefaults } from '@/cloud/team-defaults';
import { TeamMembers } from '@/cloud/team-members';
import { TeamEncryption } from '@/cloud/team-encryption';
import { TeamPanel } from '@/cloud/team-panel';
import { SettingsGroup } from '@/components/settings-group';
import { UtilityPage, UtilityPageSection } from '@/components/utility-page';
import { TeamStorageSettings } from '@/storage/storage-settings';
import { api } from '../../../cloud/convex/_generated/api.js';

export const Route = createFileRoute('/cloud')({
	validateSearch: (search: Record<string, unknown>): { invite?: string } => ({
		invite: typeof search['invite'] === 'string' ? search['invite'] : undefined,
	}),
	component: STUDIO_SYSTEMCORE ? SystemcoreCloud : CloudPage,
});

type Team = FunctionReturnType<typeof api.teams.getMine>;

function SystemcoreCloud() {
	return (
		<PageEmptyState
			icon={<CloudOffIcon />}
			title="Cloud isn’t available on Systemcore"
			description="Open Studio on your own device to sign in or link this robot. You can still edit shared dashboards here."
		/>
	);
}

function CloudPage() {
	const { invite } = Route.useSearch();
	const hash = useLocation({ select: (location) => location.hash });
	const [browser, setBrowser] = useState(() => new URLSearchParams(location.search).get('browser') === 'true');
	const device = linkSecret(hash) !== undefined;
	if (!STUDIO_NATIVE && !iosCloud && !isMobileDevice() && !browser && (invite !== undefined || device)) {
		return <OpenCloudLink invite={invite} onContinue={() => setBrowser(true)} />;
	}
	return (
		<CloudAccount
			description={
				invite === undefined
					? device
						? 'Sign in to add this device to your team.'
						: undefined
					: 'Sign in to review your team invite.'
			}
		/>
	);
}

function CloudAccount({ description }: { description: string | undefined }) {
	const { isLoading, isAuthenticated } = useConvexAuth();
	// Wait for all three queries so sections don't shift as they appear.
	const team = useQuery(api.teams.getMine, isAuthenticated ? {} : 'skip');
	const storage = useQuery(api.storage.get, isAuthenticated ? {} : 'skip');
	const sso = useQuery(api.sso.settings, isAuthenticated ? {} : 'skip');
	if (isLoading || (isAuthenticated && (team === undefined || storage === undefined || sso === undefined))) {
		return (
			<Center height="100%" role="status">
				<Spinner size="lg" label={isLoading ? 'Checking Cloud sign-in…' : 'Loading your team…'} />
			</Center>
		);
	}
	if (!isAuthenticated || team === undefined) {
		return description === undefined ? <CloudSignIn /> : <CloudSignIn description={description} />;
	}
	if (iosCloud) {
		return (
			<Layout
				contentWidth={896}
				content={
					<LayoutContent data-page-scroll padding={4}>
						<SignedIn team={team} />
					</LayoutContent>
				}
			/>
		);
	}
	return (
		<UtilityPage title="Cloud">
			<SignedIn team={team} />
		</UtilityPage>
	);
}

function SignedIn({ team }: { team: Team }) {
	const { signOut } = useAuthActions();
	const account = useQuery(api.users.getCurrent);
	const deleteAccount = useMutation(api.users.remove);
	const { invite } = Route.useSearch();
	const [signingOut, setSigningOut] = useState(false);
	const [signOutError, setSignOutError] = useState(false);
	let deleteAccountDisabledReason: string | undefined;
	if (team !== null) {
		if (team.canDelete) {
			deleteAccountDisabledReason = 'Delete your team first.';
		} else if (team.canLeave) {
			deleteAccountDisabledReason = 'Leave your team first.';
		} else {
			deleteAccountDisabledReason = 'Make another member an admin, then leave your team.';
		}
	}

	async function endSession() {
		setSignOutError(false);
		setSigningOut(true);
		try {
			await signOut();
		} catch {
			setSignOutError(true);
		}
		setSigningOut(false);
	}

	return (
		<VStack gap={8}>
			<UtilityPageSection title="Team">
				<SecretFromLink team={team} invite={invite} />
				{team === null && invite !== undefined && <JoinTeam invite={invite} />}
				<TeamPanel team={team} invite={invite} />
				{team && <TeamEncryption team={team} />}
				{team && <TeamMembers memberCount={team.memberCount} />}
				<ConnectedAgents />
			</UtilityPageSection>

			<Divider />

			<TeamDefaults team={team} />
			{team && <LinkedRobots />}

			<TeamStorageSettings team={team} />

			<UtilityPageSection title="Collaboration">
				{account && <DisplayName key={account.id} name={account.displayName} />}
				{team?.role === 'admin' && <InviteLink />}
			</UtilityPageSection>

			<Divider />

			<UtilityPageSection title="Account">
				<SignInMethods />
				<SettingsGroup>
					<ListItem
						startContent={<Icon icon={LogOutIcon} size="md" />}
						label="Sign out"
						endContent={<Button label="Sign out" isLoading={signingOut} onClick={() => void endSession()} />}
					/>
				</SettingsGroup>
				<SettingsGroup>
					<ListItem
						startContent={<Icon icon={Trash2Icon} size="md" />}
						label="Delete account"
						endContent={
							<ConfirmCloudAction
								label="Delete account"
								variant="destructive"
								title="Delete your Cloud account?"
								description="This permanently deletes your Cloud account and signs you out on all devices. Local dashboards aren’t affected."
								failureMessage="Couldn’t delete your Cloud account. Try again."
								destructive
								disabledReason={deleteAccountDisabledReason}
								onConfirm={deleteAccount}
							/>
						}
					/>
				</SettingsGroup>
				{signOutError && <Banner status="error" role="alert" title="Couldn’t sign out. Try again." />}
			</UtilityPageSection>
		</VStack>
	);
}

function DisplayName({ name }: { name: string | null }) {
	const setDisplayName = useMutation(api.users.setDisplayName);
	const [draft, setDraft] = useState<string>();
	const [saving, setSaving] = useState(false);
	const [saved, setSaved] = useState(false);
	const [error, setError] = useState<string>();

	async function save(event: SubmitEvent<HTMLFormElement>) {
		event.preventDefault();
		if (saving || draft === undefined) {
			return;
		}
		setError(undefined);
		setSaving(true);
		try {
			await setDisplayName({ displayName: draft });
			setDraft(undefined);
			setSaved(true);
		} catch (cause) {
			setError(
				cause instanceof ConvexError && typeof cause.data === 'string'
					? cause.data
					: 'Couldn’t save your display name. Try again.',
			);
		}
		setSaving(false);
	}

	return (
		<form onSubmit={(event) => void save(event)}>
			<FormLayout>
				<TextInput
					label="Display name"
					value={draft ?? name ?? ''}
					onChange={(value) => {
						setDraft(value.slice(0, displayNameMaxLength));
						setSaved(false);
					}}
					autoComplete="nickname"
					isDisabled={saving}
					isRequired
					status={error === undefined ? undefined : { type: 'error', message: error }}
				/>
				<HStack vAlign="center" wrap="wrap" gap={3}>
					<Button
						type="submit"
						label="Save display name"
						isLoading={saving}
						isDisabled={draft === undefined || draft.trim() === name}
					/>
					{saved && (
						<Text role="status" color="secondary">
							Display name saved.
						</Text>
					)}
				</HStack>
			</FormLayout>
		</form>
	);
}

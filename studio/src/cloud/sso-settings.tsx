import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { HStack, Layout, LayoutContent, LayoutFooter, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useMutation } from 'convex/react';
import type { FunctionArgs, FunctionReturnType } from 'convex/server';
import { AnimatePresence } from 'motion/react';
import { useState } from 'react';
import { Dialog, DialogHeader } from '@/components/dialog';
import { CopyField } from '@/components/copy-field';
import { api } from '../../../cloud/convex/_generated/api.js';
import type { Id } from '../../../cloud/convex/_generated/dataModel.js';
import { BrowserSignInStatus } from './browser-sign-in-status';
import { ConfirmCloudAction } from './confirm-cloud-action';

type Settings = NonNullable<FunctionReturnType<typeof api.sso.settings>>;
type Admin = NonNullable<Settings['admin']>;
export type Setup = NonNullable<FunctionArgs<typeof api.sso.start>['setup']>;
export type Tested = NonNullable<FunctionReturnType<typeof api.sso.complete>>;

type SetupProps = {
	teamId: Id<'teams'>;
	tested: Tested | undefined;
	onTest: (setup: Setup) => void;
	onSave: (tested: Tested) => void;
	onCancel: () => void;
	pending: boolean;
	error: string | undefined;
};

export function SsoSettings({ settings, ...setup }: SetupProps & { settings: Settings }) {
	const disable = useMutation(api.sso.disable);
	const [editing, setEditing] = useState(false);
	const { admin, issuer, number } = settings;
	const enabled = issuer !== null;
	const disabledReason = admin ? undefined : 'Only team admins can change SSO settings.';
	return (
		<VStack gap={2}>
			<Text color="secondary" wordBreak="break-word">
				{enabled
					? `Members can join through ${issuer} with this SSO code.`
					: 'Let members join with your team’s OpenID Connect provider.'}
			</Text>
			{enabled && <CopyField label="SSO code" value={number} />}
			{!admin && <Text color="secondary">{disabledReason}</Text>}
			<HStack gap={2} wrap="wrap">
				<Button
					label={enabled ? 'Edit SSO' : 'Set up SSO'}
					isDisabled={!admin}
					tooltip={disabledReason}
					onClick={() => setEditing(true)}
				/>
				{enabled && (
					<ConfirmCloudAction
						label="Disable SSO"
						title="Disable single sign-on?"
						description="New members won’t be able to join through SSO. Existing SSO members will lose team access when their tokens expire. Their personal accounts won’t change."
						failureMessage="Couldn’t disable SSO. Try again."
						disabledReason={disabledReason}
						destructive
						onConfirm={async () => {
							if (admin) {
								await disable({ teamId: setup.teamId, revision: admin.revision });
							}
						}}
					/>
				)}
			</HStack>
			<AnimatePresence>
				{admin && (editing || setup.tested !== undefined || setup.error !== undefined) && (
					<SetupDialog
						{...setup}
						admin={admin}
						issuer={issuer}
						onCancel={() => {
							setEditing(false);
							setup.onCancel();
						}}
					/>
				)}
			</AnimatePresence>
		</VStack>
	);
}

function SetupDialog({
	admin,
	issuer,
	teamId,
	onTest,
	onSave,
	onCancel,
	pending,
	error,
	tested,
}: SetupProps & { admin: Admin; issuer: string | null }) {
	const [url, setUrl] = useState(issuer ?? '');
	const [clientId, setClientId] = useState(admin.clientId);
	const [clientSecret, setClientSecret] = useState('');
	const [promptConsent, setPromptConsent] = useState(admin.promptConsent);
	const enabled = issuer !== null;
	const close = () => {
		if (!pending) {
			onCancel();
		}
	};
	const content = tested ? (
		<VStack gap={3}>
			<Text wordBreak="break-word">
				Sign-in and token renewal succeeded for {tested.clientId} at {tested.issuer}.
			</Text>
			<Text color="secondary">
				Anyone who can sign in to this client can join your team. Your admin account stays independent.
			</Text>
			{enabled && (
				<Text color="secondary">
					If you change the issuer or client ID, existing SSO members lose access when their tokens expire.
				</Text>
			)}
		</VStack>
	) : (
		<FormLayout>
			<Text color="secondary">
				Register a confidential OpenID Connect client for your team. Allow only team members to sign in and renew
				access.
			</Text>
			<VStack gap={1}>
				<Text>Callback URL</Text>
				<CopyField label="Callback URL" value={admin.callback} />
			</VStack>
			<Text color="secondary">
				Use the authorization code flow with S256 PKCE, client_secret_basic and the openid and offline_access scopes.
			</Text>
			<TextInput
				label="Issuer URL"
				placeholder="https://id.example.org"
				isRequired
				autoComplete="off"
				hasSpellCheck={false}
				value={url}
				onChange={setUrl}
				isDisabled={pending}
			/>
			<TextInput
				label="Client ID"
				isRequired
				autoComplete="off"
				hasSpellCheck={false}
				value={clientId}
				onChange={setClientId}
				isDisabled={pending}
			/>
			<TextInput
				label="Client secret"
				type="password"
				data-1p-ignore="true"
				autoComplete="off"
				isRequired
				value={clientSecret}
				onChange={setClientSecret}
				isDisabled={pending}
			/>
			<CheckboxInput
				label="Request consent at sign-in"
				description="Turn this on if your provider requires consent to issue refresh tokens."
				value={promptConsent}
				onChange={setPromptConsent}
				isDisabled={pending}
			/>
			<Text color="secondary">Sign in to test the connection. You’ll review the settings before saving.</Text>
		</FormLayout>
	);
	return (
		<Dialog isOpen onOpenChange={(open) => !open && close()} width={600} purpose="form">
			<form
				onSubmit={(event) => {
					event.preventDefault();
					if (pending) {
						return;
					}
					if (tested) {
						onSave(tested);
					} else {
						onTest({
							teamId,
							revision: admin.revision,
							issuer: url.trim(),
							clientId: clientId.trim(),
							clientSecret,
							promptConsent,
						});
					}
				}}
			>
				<Layout
					height={tested ? 'auto' : 'fill'}
					padding={4}
					defaultHasDividers
					header={
						<DialogHeader
							title={enabled ? 'Edit single sign-on' : 'Set up single sign-on'}
							onOpenChange={(open) => !open && close()}
						/>
					}
					content={<LayoutContent>{content}</LayoutContent>}
					footer={
						<LayoutFooter>
							<VStack gap={3}>
								{error !== undefined && <Banner status="error" role="alert" title={error} />}
								{pending && <BrowserSignInStatus message="Verify the connection in your browser." />}
								<HStack gap={2} hAlign="end">
									<Button label="Cancel" variant="ghost" isDisabled={pending} onClick={close} />
									<Button
										type="submit"
										label={tested ? (enabled ? 'Save SSO changes' : 'Enable SSO') : 'Test connection'}
										variant="primary"
										isLoading={pending}
									/>
								</HStack>
							</VStack>
						</LayoutFooter>
					}
				/>
			</form>
		</Dialog>
	);
}
